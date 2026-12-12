package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"meta-proxy/internal/cache"
	"meta-proxy/internal/config"
)

func TestProxyCachingKeyRotationAndAuth(t *testing.T) {
	var kpCalls atomic.Int32
	kpUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		kpCalls.Add(1)
		key := r.Header.Get("X-API-KEY")
		if key == "kp-exhausted-1111" {
			w.WriteHeader(http.StatusPaymentRequired)
			_, _ = w.Write([]byte(`{"message":"quota exceeded"}`))
			return
		}
		if key != "kp-good-2222" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/api/v2.2/films" && r.URL.Query().Get("keyword") == "nothinghere" {
			_, _ = w.Write([]byte(`{"items":[]}`))
			return
		}
		_, _ = w.Write([]byte(`{"kinopoiskId":301,"nameRu":"Матрица"}`))
	}))
	defer kpUpstream.Close()

	var tmdbCalls atomic.Int32
	tmdbUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tmdbCalls.Add(1)
		if r.URL.Query().Get("api_key") != "tmdb-key-1111" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"results":[{"id":603,"title":"The Matrix"}]}`))
	}))
	defer tmdbUpstream.Close()

	var imgCalls atomic.Int32
	imgUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		imgCalls.Add(1)
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte("FAKEJPEGDATA"))
	}))
	defer imgUpstream.Close()

	cfg := config.Default()
	cfg.RateLimit.Enabled = false
	cfg.Server.ClientToken = "secret-client"
	cfg.Server.AdminToken = "secret-admin"
	cfg.Sources.KP.BaseURL = kpUpstream.URL + "/api"
	cfg.Sources.KP.APIKeys = []string{"kp-exhausted-1111", "kp-good-2222"}
	cfg.Sources.TMDB.BaseURL = tmdbUpstream.URL + "/3"
	cfg.Sources.TMDB.APIKeys = []string{"tmdb-key-1111"}
	cfg.Sources.TMDB.ImageProxy.Enabled = true
	cfg.Sources.TMDB.ImageProxy.BaseURL = imgUpstream.URL
	cfg.Sources.TMDB.ImageProxy.CacheDir = t.TempDir()

	store, err := cache.OpenSQLite(":memory:", true)
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer store.Close()

	imgStore, err := cache.NewImageStore(cfg.Sources.TMDB.ImageProxy.CacheDir, 100)
	if err != nil {
		t.Fatalf("init img store: %v", err)
	}

	srv := NewServer(cfg, store, imgStore)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	doReq := func(path string, headers map[string]string) (*http.Response, string) {
		t.Helper()
		req, err := http.NewRequest(http.MethodGet, ts.URL+path, nil)
		if err != nil {
			t.Fatalf("new req: %v", err)
		}
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("do req: %v", err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp, string(b)
	}

	// 1. Missing client token -> 401
	resp, _ := doReq("/kp/v2.2/films/301", nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", resp.StatusCode)
	}

	auth := map[string]string{"X-Client-Token": "secret-client"}

	// 2. KP request: first key gets 402, automatically rotates to second key -> 200 MISS
	resp, body := doReq("/kp/v2.2/films/301", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "MISS" {
		t.Fatalf("expected 200 MISS, got %d %s body=%s", resp.StatusCode, resp.Header.Get("X-Cache"), body)
	}
	if kpCalls.Load() != 2 {
		t.Fatalf("expected 2 upstream KP calls (402 + retry), got %d", kpCalls.Load())
	}

	// 3. Second KP request -> 200 HIT, no new upstream call
	resp, _ = doReq("/kp/v2.2/films/301", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "HIT" {
		t.Fatalf("expected 200 HIT, got %d %s", resp.StatusCode, resp.Header.Get("X-Cache"))
	}
	if kpCalls.Load() != 2 {
		t.Fatalf("expected still 2 upstream KP calls, got %d", kpCalls.Load())
	}

	// 4. Empty search should NOT be cached
	resp, _ = doReq("/kp/v2.2/films?keyword=nothinghere&page=1", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "MISS" {
		t.Fatalf("expected MISS on empty search, got %d %s", resp.StatusCode, resp.Header.Get("X-Cache"))
	}
	resp, _ = doReq("/kp/v2.2/films?keyword=nothinghere&page=1", auth)
	if resp.Header.Get("X-Cache") != "MISS" {
		t.Fatalf("expected second empty search to remain MISS, got %s", resp.Header.Get("X-Cache"))
	}

	// 5. TMDB query normalization: case & param order & stripped api_key hit the same cache
	resp, _ = doReq("/tmdb/search/multi?query=Matrix&language=ru-RU&api_key=ignored", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "MISS" {
		t.Fatalf("expected TMDB MISS, got %d %s", resp.StatusCode, resp.Header.Get("X-Cache"))
	}
	resp, _ = doReq("/tmdb/search/multi?language=ru-RU&query=%20matrix%20", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "HIT" {
		t.Fatalf("expected TMDB normalized HIT, got %d %s", resp.StatusCode, resp.Header.Get("X-Cache"))
	}
	if tmdbCalls.Load() != 1 {
		t.Fatalf("expected 1 TMDB upstream call, got %d", tmdbCalls.Load())
	}

	// 6. ?refresh=1 forces bypass
	resp, _ = doReq("/tmdb/search/multi?language=ru-RU&query=matrix&refresh=1", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "BYPASS" {
		t.Fatalf("expected TMDB BYPASS, got %d %s", resp.StatusCode, resp.Header.Get("X-Cache"))
	}
	if tmdbCalls.Load() != 2 {
		t.Fatalf("expected 2 TMDB upstream calls after refresh, got %d", tmdbCalls.Load())
	}

	// 7. Image proxy caches to disk
	resp, imgBody := doReq("/tmdb-img/w500/poster123.jpg", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "MISS" || imgBody != "FAKEJPEGDATA" {
		t.Fatalf("unexpected image MISS: %d %s", resp.StatusCode, resp.Header.Get("X-Cache"))
	}
	resp, imgBody = doReq("/tmdb-img/w500/poster123.jpg", auth)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("X-Cache") != "HIT" || imgBody != "FAKEJPEGDATA" {
		t.Fatalf("unexpected image HIT: %d %s", resp.StatusCode, resp.Header.Get("X-Cache"))
	}
	if imgCalls.Load() != 1 {
		t.Fatalf("expected 1 image upstream call, got %d", imgCalls.Load())
	}

	// 8. Admin stats endpoint
	resp, _ = doReq("/admin/stats", map[string]string{"X-Admin-Token": "secret-admin"})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on admin stats, got %d", resp.StatusCode)
	}
}
