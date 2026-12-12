package proxy

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestDoHResolverResolveAndCache(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.Header.Get("Accept") != "application/dns-json" {
			t.Errorf("unexpected Accept header: %q", r.Header.Get("Accept"))
		}
		if r.URL.Query().Get("name") != "api.themoviedb.org" {
			t.Errorf("unexpected name query: %q", r.URL.Query().Get("name"))
		}
		_ = json.NewEncoder(w).Encode(dohResponse{
			Status: 0,
			Answer: []dohAnswer{
				{Type: 5, TTL: 60, Data: "alias.example.com."},
				{Type: 1, TTL: 60, Data: "127.0.0.1"},
				{Type: 1, TTL: 60, Data: "54.192.138.2"},
				{Type: 1, TTL: 120, Data: "54.192.138.23"},
			},
		})
	}))
	defer srv.Close()

	res := newDoHResolver(srv.URL)
	ips1, err := res.resolveA(context.Background(), "api.themoviedb.org")
	if err != nil {
		t.Fatalf("resolveA failed: %v", err)
	}
	if len(ips1) != 2 || ips1[0] != "54.192.138.2" || ips1[1] != "54.192.138.23" {
		t.Fatalf("unexpected ips: %v", ips1)
	}

	ips2, err := res.resolveA(context.Background(), "API.THEMOVIEDB.ORG.")
	if err != nil {
		t.Fatalf("cached resolveA failed: %v", err)
	}
	if len(ips2) != 2 {
		t.Fatalf("unexpected cached ips: %v", ips2)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected 1 DoH request due to caching, got %d", hits.Load())
	}
}
