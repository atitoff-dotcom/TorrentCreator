package proxy

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

type dohAnswer struct {
	Type int    `json:"type"`
	TTL  int    `json:"TTL"`
	Data string `json:"data"`
}

type dohResponse struct {
	Status int         `json:"Status"`
	Answer []dohAnswer `json:"Answer"`
}

type dohCacheEntry struct {
	ips       []string
	expiresAt time.Time
}

type dohResolver struct {
	endpoint   string
	httpClient *http.Client
	dialer     *net.Dialer

	mu    sync.RWMutex
	cache map[string]dohCacheEntry
	sf    singleflight.Group
}

func newDoHResolver(endpoint string) *dohResolver {
	return &dohResolver{
		endpoint: strings.TrimSpace(endpoint),
		httpClient: &http.Client{
			Timeout: 5 * time.Second,
		},
		dialer: &net.Dialer{
			Timeout:   10 * time.Second,
			KeepAlive: 30 * time.Second,
		},
		cache: make(map[string]dohCacheEntry),
	}
}

func buildHTTPTransport(dohURL string) http.RoundTripper {
	base, ok := http.DefaultTransport.(*http.Transport)
	var tr *http.Transport
	if ok {
		tr = base.Clone()
	} else {
		tr = &http.Transport{}
	}
	dohURL = strings.TrimSpace(dohURL)
	if dohURL == "" {
		return tr
	}
	resolver := newDoHResolver(dohURL)
	tr.DialContext = resolver.DialContext
	return tr
}

func (r *dohResolver) DialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return r.dialer.DialContext(ctx, network, addr)
	}
	if net.ParseIP(host) != nil || strings.EqualFold(host, "localhost") || strings.HasSuffix(strings.ToLower(host), ".local") {
		return r.dialer.DialContext(ctx, network, addr)
	}

	ips, err := r.resolveA(ctx, host)
	if err != nil || len(ips) == 0 {
		if err != nil {
			log.Printf("doh: resolve %s failed (%v), falling back to system DNS", host, err)
		}
		return r.dialer.DialContext(ctx, network, addr)
	}

	var lastErr error
	for _, ip := range ips {
		conn, dialErr := r.dialer.DialContext(ctx, "tcp4", net.JoinHostPort(ip, port))
		if dialErr == nil {
			return conn, nil
		}
		lastErr = dialErr
	}
	return nil, lastErr
}

func (r *dohResolver) resolveA(ctx context.Context, host string) ([]string, error) {
	key := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	now := time.Now()

	r.mu.RLock()
	if entry, ok := r.cache[key]; ok && now.Before(entry.expiresAt) {
		ips := append([]string(nil), entry.ips...)
		r.mu.RUnlock()
		return ips, nil
	}
	r.mu.RUnlock()

	v, err, _ := r.sf.Do(key, func() (any, error) {
		ips, ttl, qErr := r.queryDoH(ctx, key)
		if qErr != nil {
			return nil, qErr
		}
		if ttl < 30*time.Second {
			ttl = 30 * time.Second
		}
		if ttl > 30*time.Minute {
			ttl = 30 * time.Minute
		}
		r.mu.Lock()
		r.cache[key] = dohCacheEntry{
			ips:       ips,
			expiresAt: time.Now().Add(ttl),
		}
		r.mu.Unlock()
		return ips, nil
	})
	if err != nil {
		return nil, err
	}
	return append([]string(nil), v.([]string)...), nil
}

func (r *dohResolver) queryDoH(ctx context.Context, host string) ([]string, time.Duration, error) {
	sep := "?"
	if strings.Contains(r.endpoint, "?") {
		sep = "&"
	}
	reqURL := fmt.Sprintf("%s%sname=%s&type=A", r.endpoint, sep, url.QueryEscape(host))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, reqURL, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Accept", "application/dns-json")

	resp, err := r.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, 0, fmt.Errorf("doh HTTP %d", resp.StatusCode)
	}

	var parsed dohResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, 0, err
	}
	if parsed.Status != 0 {
		return nil, 0, fmt.Errorf("doh DNS status %d", parsed.Status)
	}

	var ips []string
	minTTL := 0
	for _, ans := range parsed.Answer {
		if ans.Type != 1 {
			continue
		}
		ip := net.ParseIP(strings.TrimSpace(ans.Data))
		if ip == nil || ip.To4() == nil || ip.IsLoopback() || ip.IsUnspecified() {
			continue
		}
		ips = append(ips, ip.String())
		if ans.TTL > 0 && (minTTL == 0 || ans.TTL < minTTL) {
			minTTL = ans.TTL
		}
	}
	if len(ips) == 0 {
		return nil, 0, fmt.Errorf("doh returned no usable A records for %s", host)
	}
	ttl := time.Duration(minTTL) * time.Second
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	return ips, ttl, nil
}
