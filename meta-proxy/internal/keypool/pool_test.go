package keypool

import (
	"net/http"
	"testing"
	"time"
)

func TestPoolRoundRobinAndCooldown(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	p := New("kp", []string{"kp-key-11111111", "kp-key-22222222", "kp-key-33333333"}, CooldownPolicy{
		Cooldown401: 24 * time.Hour,
		Cooldown402: 6 * time.Hour,
		Cooldown429: 5 * time.Second,
	})
	p.nowFn = func() time.Time { return now }

	k1, ok := p.Acquire(nil)
	if !ok || k1 != "kp-key-11111111" {
		t.Fatalf("expected key 1, got %q (ok=%v)", k1, ok)
	}
	k2, ok := p.Acquire(nil)
	if !ok || k2 != "kp-key-22222222" {
		t.Fatalf("expected key 2, got %q (ok=%v)", k2, ok)
	}

	// Simulate 402 quota exhaustion on key 1 and 429 on key 2
	if !p.ReportError(k1, http.StatusPaymentRequired, "") {
		t.Fatalf("expected retry on 402")
	}
	if !p.ReportError(k2, http.StatusTooManyRequests, "10") {
		t.Fatalf("expected retry on 429")
	}

	// Only key 3 should be available now
	k3, ok := p.Acquire(nil)
	if !ok || k3 != "kp-key-33333333" {
		t.Fatalf("expected key 3, got %q (ok=%v)", k3, ok)
	}
	// Another acquire should still return key 3 (others in cooldown)
	k3Again, ok := p.Acquire(nil)
	if !ok || k3Again != "kp-key-33333333" {
		t.Fatalf("expected key 3 again, got %q (ok=%v)", k3Again, ok)
	}

	// Advance time by 11 seconds: key 2 (429 Retry-After: 10) should recover, key 1 still in 402 cooldown
	now = now.Add(11 * time.Second)
	kNext, ok := p.Acquire(map[string]struct{}{"kp-key-33333333": {}})
	if !ok || kNext != "kp-key-22222222" {
		t.Fatalf("expected recovered key 2, got %q (ok=%v)", kNext, ok)
	}

	// Stats should mask secrets
	stats := p.Stats()
	if len(stats) != 3 {
		t.Fatalf("expected 3 stats, got %d", len(stats))
	}
	if stats[0].KeyMasked != "kp-k...1111" || stats[0].Status != "cooldown" {
		t.Fatalf("unexpected stat[0]: %+v", stats[0])
	}
}

func TestPoolUpdateKeysPreservesState(t *testing.T) {
	p := New("tmdb", []string{"tmdb-aaaa-1111", "tmdb-bbbb-2222"}, CooldownPolicy{Cooldown429: time.Minute})
	k1, _ := p.Acquire(nil)
	p.ReportError(k1, http.StatusTooManyRequests, "")

	p.UpdateKeys([]string{"tmdb-aaaa-1111", "tmdb-cccc-3333"})
	stats := p.Stats()
	if len(stats) != 2 {
		t.Fatalf("expected 2 keys, got %d", len(stats))
	}
	if stats[0].Status != "cooldown" || stats[0].Requests != 1 {
		t.Fatalf("expected preserved cooldown & requests for key 1, got %+v", stats[0])
	}
	if stats[1].Status != "active" || stats[1].Requests != 0 {
		t.Fatalf("expected fresh key 3, got %+v", stats[1])
	}
}
