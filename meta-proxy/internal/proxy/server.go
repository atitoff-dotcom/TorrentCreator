package proxy

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sync/singleflight"

	"meta-proxy/internal/cache"
	"meta-proxy/internal/config"
	"meta-proxy/internal/keypool"
)

const maxUpstreamBodyBytes = 10 << 20 // 10 MiB

type Server struct {
	mu             sync.RWMutex
	cfg            *config.Config
	store          *cache.SQLiteStore
	imgStore       *cache.ImageStore
	tmdbPool       *keypool.Pool
	kpPool         *keypool.Pool
	httpClient     *http.Client
	sfGroup        singleflight.Group
	limiter        *IPRateLimiter
	refreshLimiter *IPRateLimiter
	startedAt      time.Time

	hitsCount   atomic.Int64
	missesCount atomic.Int64
	staleCount  atomic.Int64
}

func NewServer(cfg *config.Config, store *cache.SQLiteStore, imgStore *cache.ImageStore) *Server {
	s := &Server{
		cfg:      cfg,
		store:    store,
		imgStore: imgStore,
		tmdbPool: keypool.New("tmdb", cfg.Sources.TMDB.APIKeys, keypool.CooldownPolicy{
			Cooldown401: cfg.Sources.TMDB.Cooldown401.Std(),
			Cooldown429: cfg.Sources.TMDB.Cooldown429.Std(),
		}),
		kpPool: keypool.New("kp", cfg.Sources.KP.APIKeys, keypool.CooldownPolicy{
			Cooldown401:       cfg.Sources.KP.Cooldown401.Std(),
			Cooldown402:       cfg.Sources.KP.Cooldown402.Std(),
			Cooldown402MidMSK: cfg.Sources.KP.Cooldown402Midnight,
			Cooldown429:       cfg.Sources.KP.Cooldown429.Std(),
		}),
		httpClient: &http.Client{
			Timeout:   cfg.Server.UpstreamTimeout.Std(),
			Transport: buildHTTPTransport(cfg.Server.DNSOverHTTPS),
		},
		startedAt: time.Now(),
	}
	if cfg.RateLimit.Enabled {
		s.limiter = NewIPRateLimiter(cfg.RateLimit.RPS, cfg.RateLimit.Burst)
		if cfg.RateLimit.RefreshRPS > 0 && cfg.RateLimit.RefreshBurst > 0 {
			s.refreshLimiter = NewIPRateLimiter(cfg.RateLimit.RefreshRPS, cfg.RateLimit.RefreshBurst)
		}
	}
	return s
}

// ReloadConfig updates mutable runtime settings (API keys, cooldowns, TTLs, tokens) without downtime.
func (s *Server) ReloadConfig(newCfg *config.Config) {
	s.mu.Lock()
	oldDoH := s.cfg.Server.DNSOverHTTPS
	s.cfg = newCfg
	if newCfg.Server.DNSOverHTTPS != oldDoH {
		s.httpClient = &http.Client{
			Timeout:   newCfg.Server.UpstreamTimeout.Std(),
			Transport: buildHTTPTransport(newCfg.Server.DNSOverHTTPS),
		}
	} else {
		s.httpClient = &http.Client{
			Timeout:   newCfg.Server.UpstreamTimeout.Std(),
			Transport: s.httpClient.Transport,
		}
	}
	s.mu.Unlock()

	s.tmdbPool.UpdateKeys(newCfg.Sources.TMDB.APIKeys)
	s.tmdbPool.UpdatePolicy(keypool.CooldownPolicy{
		Cooldown401: newCfg.Sources.TMDB.Cooldown401.Std(),
		Cooldown429: newCfg.Sources.TMDB.Cooldown429.Std(),
	})

	s.kpPool.UpdateKeys(newCfg.Sources.KP.APIKeys)
	s.kpPool.UpdatePolicy(keypool.CooldownPolicy{
		Cooldown401:       newCfg.Sources.KP.Cooldown401.Std(),
		Cooldown402:       newCfg.Sources.KP.Cooldown402.Std(),
		Cooldown402MidMSK: newCfg.Sources.KP.Cooldown402Midnight,
		Cooldown429:       newCfg.Sources.KP.Cooldown429.Std(),
	})
}

func (s *Server) getConfig() *config.Config {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.cfg
}

func (s *Server) getHTTPClient() *http.Client {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.httpClient
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.handleHealth)
	mux.HandleFunc("GET /admin/stats", s.handleAdminStats)
	mux.HandleFunc("GET /tmdb/{path...}", s.withClientAuth(s.handleTMDB))
	mux.HandleFunc("GET /kp/{path...}", s.withClientAuth(s.handleKP))
	mux.HandleFunc("GET /tmdb-img/{path...}", s.withClientAuth(s.handleTMDBImage))
	return s.withLogging(mux)
}

func (s *Server) withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rw := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rw, r)
		cacheHdr := rw.Header().Get("X-Cache")
		if cacheHdr == "" {
			cacheHdr = "-"
		}
		log.Printf("%s %s -> %d (%s) [%s]", r.Method, r.URL.Path, rw.status, time.Since(start).Round(time.Millisecond), cacheHdr)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (s *Server) withClientAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cfg := s.getConfig()
		if cfg.RateLimit.Enabled {
			ip := clientIP(r, cfg.Server.TrustProxy)
			if !s.limiter.Allow(ip) {
				writeJSONError(w, http.StatusTooManyRequests, "rate limit exceeded")
				return
			}
		}
		if cfg.Server.ClientToken != "" {
			tok := extractToken(r, "X-Client-Token")
			if !secureEquals(tok, cfg.Server.ClientToken) {
				writeJSONError(w, http.StatusUnauthorized, "invalid client token")
				return
			}
		}
		next(w, r)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "ok",
		"uptime": time.Since(s.startedAt).Round(time.Second).String(),
	})
}

func (s *Server) handleAdminStats(w http.ResponseWriter, r *http.Request) {
	cfg := s.getConfig()
	if cfg.Server.AdminToken == "" {
		writeJSONError(w, http.StatusForbidden, "admin endpoint disabled (set server.admin_token)")
		return
	}
	tok := extractToken(r, "X-Admin-Token")
	if !secureEquals(tok, cfg.Server.AdminToken) {
		writeJSONError(w, http.StatusUnauthorized, "invalid admin token")
		return
	}

	cacheStats, err := s.store.Stats()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	hits := s.hitsCount.Load()
	misses := s.missesCount.Load()
	total := hits + misses
	hitRate := 0.0
	if total > 0 {
		hitRate = float64(hits) / float64(total) * 100.0
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"uptime": time.Since(s.startedAt).Round(time.Second).String(),
		"session": map[string]any{
			"hits":        hits,
			"misses":      misses,
			"stale":       s.staleCount.Load(),
			"hit_rate_pc": fmt.Sprintf("%.1f%%", hitRate),
		},
		"cache": cacheStats,
		"keys": map[string]any{
			"tmdb": s.tmdbPool.Stats(),
			"kp":   s.kpPool.Stats(),
		},
	})
}

func (s *Server) handleTMDB(w http.ResponseWriter, r *http.Request) {
	cfg := s.getConfig()
	if !cfg.Sources.TMDB.Enabled {
		writeJSONError(w, http.StatusServiceUnavailable, "tmdb source disabled")
		return
	}

	subPath := strings.TrimPrefix(r.PathValue("path"), "/")
	// Strip optional leading "3/" in case client sends /tmdb/3/search/multi
	subPath = strings.TrimPrefix(subPath, "3/")
	if subPath == "" || strings.Contains(subPath, "..") {
		writeJSONError(w, http.StatusBadRequest, "invalid tmdb path")
		return
	}

	rawQuery := r.URL.Query()
	refresh := s.wantsRefresh(r, rawQuery, cfg)
	// Strip proxy control params & any client-supplied api_key before caching/forwarding
	cleanQuery := cloneQueryWithout(rawQuery, "api_key", "refresh")

	isSearch := strings.HasPrefix(subPath, "search/")
	cacheKey := buildCacheKey("tmdb", subPath, cleanQuery, "query")
	ttl := cfg.Cache.DetailsTTL.Std()
	if isSearch {
		ttl = cfg.Cache.SearchTTL.Std()
	}

	s.serveCachedUpstream(w, r, upstreamSpec{
		source:   "tmdb",
		cacheKey: cacheKey,
		ttl:      ttl,
		refresh:  refresh,
		isSearch: isSearch,
		pool:     s.tmdbPool,
		buildReq: func(apiKey string) (*http.Request, error) {
			q := cloneQueryWithout(cleanQuery)
			q.Set("api_key", apiKey)
			targetURL := fmt.Sprintf("%s/%s?%s", cfg.Sources.TMDB.BaseURL, subPath, q.Encode())
			req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, targetURL, nil)
			if err != nil {
				return nil, err
			}
			req.Header.Set("Accept", "application/json")
			return req, nil
		},
	})
}

func (s *Server) handleKP(w http.ResponseWriter, r *http.Request) {
	cfg := s.getConfig()
	if !cfg.Sources.KP.Enabled {
		writeJSONError(w, http.StatusServiceUnavailable, "kinopoisk source disabled")
		return
	}

	subPath := strings.TrimPrefix(r.PathValue("path"), "/")
	// Strip optional leading "api/" in case client sends /kp/api/v2.2/films
	subPath = strings.TrimPrefix(subPath, "api/")
	if subPath == "" || strings.Contains(subPath, "..") {
		writeJSONError(w, http.StatusBadRequest, "invalid kinopoisk path")
		return
	}

	rawQuery := r.URL.Query()
	refresh := s.wantsRefresh(r, rawQuery, cfg)
	cleanQuery := cloneQueryWithout(rawQuery, "refresh")

	isSearch := cleanQuery.Has("keyword") || strings.Contains(subPath, "search-by-keyword")
	cacheKey := buildCacheKey("kp", subPath, cleanQuery, "keyword")
	ttl := cfg.Cache.DetailsTTL.Std()
	if isSearch {
		ttl = cfg.Cache.SearchTTL.Std()
	}

	s.serveCachedUpstream(w, r, upstreamSpec{
		source:   "kp",
		cacheKey: cacheKey,
		ttl:      ttl,
		refresh:  refresh,
		isSearch: isSearch,
		pool:     s.kpPool,
		buildReq: func(apiKey string) (*http.Request, error) {
			targetURL := fmt.Sprintf("%s/%s", cfg.Sources.KP.BaseURL, subPath)
			if encoded := cleanQuery.Encode(); encoded != "" {
				targetURL += "?" + encoded
			}
			req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, targetURL, nil)
			if err != nil {
				return nil, err
			}
			req.Header.Set("X-API-KEY", apiKey)
			req.Header.Set("Accept", "application/json")
			req.Header.Set("Content-Type", "application/json")
			return req, nil
		},
	})
}

func (s *Server) handleTMDBImage(w http.ResponseWriter, r *http.Request) {
	cfg := s.getConfig()
	if !cfg.Sources.TMDB.ImageProxy.Enabled || s.imgStore == nil {
		writeJSONError(w, http.StatusNotFound, "image proxy disabled")
		return
	}

	rel, err := cache.ValidateImagePath(r.PathValue("path"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid image path")
		return
	}

	if data, ct, ok := s.imgStore.Get(rel); ok {
		s.hitsCount.Add(1)
		w.Header().Set("Content-Type", ct)
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Header().Set("X-Cache", "HIT")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
		return
	}

	type imgRes struct {
		body        []byte
		contentType string
		status      int
	}
	v, err, _ := s.sfGroup.Do("img:"+rel, func() (any, error) {
		targetURL := cfg.Sources.TMDB.ImageProxy.BaseURL + "/" + rel
		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, targetURL, nil)
		if err != nil {
			return nil, err
		}
		resp, err := s.getHTTPClient().Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()

		body, err := io.ReadAll(io.LimitReader(resp.Body, maxUpstreamBodyBytes))
		if err != nil {
			return nil, err
		}
		ct := resp.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/octet-stream"
		}
		if resp.StatusCode == http.StatusOK && len(body) > 0 {
			_ = s.imgStore.Set(rel, body)
		}
		return imgRes{body: body, contentType: ct, status: resp.StatusCode}, nil
	})
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, "upstream image fetch failed")
		return
	}

	res := v.(imgRes)
	s.missesCount.Add(1)
	w.Header().Set("Content-Type", res.contentType)
	w.Header().Set("X-Cache", "MISS")
	if res.status == http.StatusOK {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	w.WriteHeader(res.status)
	_, _ = w.Write(res.body)
}

type upstreamSpec struct {
	source   string
	cacheKey string
	ttl      time.Duration
	refresh  bool
	isSearch bool
	pool     *keypool.Pool
	buildReq func(apiKey string) (*http.Request, error)
}

type upstreamResult struct {
	status      int
	contentType string
	body        []byte
	fromStale   bool
}

func (s *Server) serveCachedUpstream(w http.ResponseWriter, r *http.Request, spec upstreamSpec) {
	cfg := s.getConfig()

	var staleEntry *cache.Entry
	if !spec.refresh {
		entry, state, err := s.store.Get(spec.cacheKey, spec.ttl)
		if err == nil {
			switch state {
			case cache.Fresh:
				s.hitsCount.Add(1)
				w.Header().Set("Content-Type", entry.ContentType)
				w.Header().Set("X-Cache", "HIT")
				w.WriteHeader(entry.Status)
				_, _ = w.Write(entry.Body)
				return
			case cache.Stale:
				eCopy := entry
				staleEntry = &eCopy
			}
		}
	}

	sfKey := spec.cacheKey
	if spec.refresh {
		sfKey = "refresh:" + spec.cacheKey
	}

	v, err, _ := s.sfGroup.Do(sfKey, func() (any, error) {
		res, fetchErr := s.fetchWithKeyRotation(spec)
		if fetchErr != nil {
			if staleEntry != nil && cfg.Cache.StaleIfError {
				return upstreamResult{
					status:      staleEntry.Status,
					contentType: staleEntry.ContentType,
					body:        staleEntry.Body,
					fromStale:   true,
				}, nil
			}
			return nil, fetchErr
		}

		// Cache only HTTP 200 responses, and optionally skip empty search results.
		if res.status == http.StatusOK && len(res.body) > 0 {
			shouldCache := true
			if spec.isSearch && !cfg.Cache.CacheEmptySearch && isEmptySearchResponse(spec.source, res.body) {
				shouldCache = false
			}
			if shouldCache {
				if err := s.store.Set(spec.cacheKey, spec.source, res.status, res.contentType, res.body); err != nil {
					log.Printf("cache write error (%s): %v", spec.cacheKey, err)
				}
			}
		}
		return res, nil
	})

	if err != nil {
		if errors.Is(err, errNoKeysAvailable) {
			writeJSONError(w, http.StatusServiceUnavailable, "all upstream api keys exhausted or in cooldown")
			return
		}
		writeJSONError(w, http.StatusBadGateway, err.Error())
		return
	}

	res := v.(upstreamResult)
	if res.fromStale {
		s.staleCount.Add(1)
		w.Header().Set("X-Cache", "STALE")
	} else {
		s.missesCount.Add(1)
		if spec.refresh {
			w.Header().Set("X-Cache", "BYPASS")
		} else {
			w.Header().Set("X-Cache", "MISS")
		}
	}
	w.Header().Set("Content-Type", res.contentType)
	w.WriteHeader(res.status)
	_, _ = w.Write(res.body)
}

var errNoKeysAvailable = errors.New("no api keys available")

func (s *Server) fetchWithKeyRotation(spec upstreamSpec) (upstreamResult, error) {
	tried := make(map[string]struct{})
	maxAttempts := spec.pool.Len()
	if maxAttempts == 0 {
		return upstreamResult{}, errNoKeysAvailable
	}

	var lastResult upstreamResult
	var haveLastResult bool

	for attempt := 0; attempt < maxAttempts; attempt++ {
		apiKey, ok := spec.pool.Acquire(tried)
		if !ok {
			break
		}
		tried[apiKey] = struct{}{}

		req, err := spec.buildReq(apiKey)
		if err != nil {
			return upstreamResult{}, err
		}
		resp, err := s.getHTTPClient().Do(req)
		if err != nil {
			return upstreamResult{}, fmt.Errorf("upstream %s request failed: %w", spec.source, err)
		}

		body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxUpstreamBodyBytes))
		_ = resp.Body.Close()
		if readErr != nil {
			return upstreamResult{}, fmt.Errorf("read upstream %s body: %w", spec.source, readErr)
		}

		ct := resp.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/json; charset=utf-8"
		}

		shouldRetry := spec.pool.ReportError(apiKey, resp.StatusCode, resp.Header.Get("Retry-After"))
		lastResult = upstreamResult{
			status:      resp.StatusCode,
			contentType: ct,
			body:        body,
		}
		haveLastResult = true

		if !shouldRetry {
			return lastResult, nil
		}
		log.Printf("[%s] key rotated due to HTTP %d (attempt %d/%d)", spec.source, resp.StatusCode, attempt+1, maxAttempts)
	}

	if haveLastResult {
		return lastResult, nil
	}
	return upstreamResult{}, errNoKeysAvailable
}

func (s *Server) wantsRefresh(r *http.Request, q url.Values, cfg *config.Config) bool {
	if !cfg.Cache.AllowRefresh {
		return false
	}
	want := q.Get("refresh") == "1" || strings.EqualFold(q.Get("refresh"), "true") || r.Header.Get("X-Cache-Bypass") == "1"
	if !want {
		return false
	}
	if cfg.RateLimit.Enabled && s.refreshLimiter != nil {
		ip := clientIP(r, cfg.Server.TrustProxy)
		if !s.refreshLimiter.Allow(ip) {
			return false
		}
	}
	return true
}

func buildCacheKey(source, path string, query url.Values, normalizeParam string) string {
	var b strings.Builder
	b.WriteString(source)
	b.WriteByte(':')
	b.WriteString(strings.TrimPrefix(path, "/"))

	if len(query) == 0 {
		return b.String()
	}

	keys := make([]string, 0, len(query))
	for k := range query {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	b.WriteByte('?')
	first := true
	for _, k := range keys {
		vals := append([]string(nil), query[k]...)
		if k == normalizeParam {
			for i, v := range vals {
				vals[i] = strings.ToLower(strings.TrimSpace(v))
			}
		}
		sort.Strings(vals)
		for _, v := range vals {
			if !first {
				b.WriteByte('&')
			}
			first = false
			b.WriteString(url.QueryEscape(k))
			b.WriteByte('=')
			b.WriteString(url.QueryEscape(v))
		}
	}
	return b.String()
}

func cloneQueryWithout(q url.Values, drop ...string) url.Values {
	dropSet := make(map[string]struct{}, len(drop))
	for _, d := range drop {
		dropSet[d] = struct{}{}
	}
	out := make(url.Values, len(q))
	for k, vals := range q {
		if _, skip := dropSet[k]; skip {
			continue
		}
		out[k] = append([]string(nil), vals...)
	}
	return out
}

func isEmptySearchResponse(source string, body []byte) bool {
	switch source {
	case "tmdb":
		var payload struct {
			Results []json.RawMessage `json:"results"`
		}
		if err := json.Unmarshal(body, &payload); err == nil {
			return len(payload.Results) == 0
		}
	case "kp":
		var payload struct {
			Items []json.RawMessage `json:"items"`
			Films []json.RawMessage `json:"films"`
		}
		if err := json.Unmarshal(body, &payload); err == nil {
			return len(payload.Items) == 0 && len(payload.Films) == 0
		}
	}
	return false
}

func extractToken(r *http.Request, headerName string) string {
	if v := strings.TrimSpace(r.Header.Get(headerName)); v != "" {
		return v
	}
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
		return strings.TrimSpace(auth[7:])
	}
	return ""
}

func secureEquals(a, b string) bool {
	if len(a) != len(b) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeJSONError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
