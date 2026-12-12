package keypool

import (
	"net/http"
	"strconv"
	"sync"
	"time"
)

type CooldownPolicy struct {
	Cooldown401        time.Duration
	Cooldown402        time.Duration
	Cooldown402MidMSK  bool
	Cooldown429        time.Duration
}

type keyEntry struct {
	value         string
	cooldownUntil time.Time
	lastReason    string
	requests      int64
	errors        int64
}

type KeyStat struct {
	KeyMasked     string `json:"key"`
	Status        string `json:"status"`
	CooldownUntil string `json:"cooldown_until,omitempty"`
	LastReason    string `json:"last_reason,omitempty"`
	Requests      int64  `json:"requests"`
	Errors        int64  `json:"errors"`
}

type Pool struct {
	mu     sync.Mutex
	name   string
	policy CooldownPolicy
	keys   []*keyEntry
	next   int
	nowFn  func() time.Time
}

func New(name string, keys []string, policy CooldownPolicy) *Pool {
	p := &Pool{
		name:   name,
		policy: policy,
		nowFn:  time.Now,
	}
	p.UpdateKeys(keys)
	return p
}

// UpdateKeys replaces the key list while preserving stats/cooldowns for unchanged keys.
func (p *Pool) UpdateKeys(keys []string) {
	p.mu.Lock()
	defer p.mu.Unlock()

	existing := make(map[string]*keyEntry, len(p.keys))
	for _, e := range p.keys {
		existing[e.value] = e
	}

	nextKeys := make([]*keyEntry, 0, len(keys))
	for _, k := range keys {
		if k == "" {
			continue
		}
		if prev, ok := existing[k]; ok {
			nextKeys = append(nextKeys, prev)
		} else {
			nextKeys = append(nextKeys, &keyEntry{value: k})
		}
	}
	p.keys = nextKeys
	if p.next >= len(p.keys) {
		p.next = 0
	}
}

func (p *Pool) UpdatePolicy(policy CooldownPolicy) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.policy = policy
}

func (p *Pool) Len() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.keys)
}

// Acquire returns the next available key using round-robin, skipping keys in cooldown
// and keys present in the exclude set (used during retry within one request).
func (p *Pool) Acquire(exclude map[string]struct{}) (string, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()

	n := len(p.keys)
	if n == 0 {
		return "", false
	}

	now := p.nowFn()
	for i := 0; i < n; i++ {
		idx := (p.next + i) % n
		entry := p.keys[idx]
		if exclude != nil {
			if _, skip := exclude[entry.value]; skip {
				continue
			}
		}
		if !entry.cooldownUntil.IsZero() && now.Before(entry.cooldownUntil) {
			continue
		}
		// Cooldown expired — clear reason
		if !entry.cooldownUntil.IsZero() {
			entry.cooldownUntil = time.Time{}
			entry.lastReason = ""
		}
		p.next = (idx + 1) % n
		entry.requests++
		return entry.value, true
	}
	return "", false
}

// ReportError puts the key into cooldown based on HTTP status code.
// Returns true if the caller should retry the request with another key.
func (p *Pool) ReportError(key string, statusCode int, retryAfterHeader string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()

	var target *keyEntry
	for _, e := range p.keys {
		if e.value == key {
			target = e
			break
		}
	}
	if target == nil {
		return false
	}

	now := p.nowFn()
	switch statusCode {
	case http.StatusUnauthorized, http.StatusForbidden:
		cd := p.policy.Cooldown401
		if cd <= 0 {
			cd = 24 * time.Hour
		}
		target.errors++
		target.cooldownUntil = now.Add(cd)
		target.lastReason = "HTTP " + strconv.Itoa(statusCode)
		return true

	case http.StatusPaymentRequired: // 402 - Kinopoisk daily quota exhausted
		target.errors++
		if p.policy.Cooldown402MidMSK {
			target.cooldownUntil = nextMidnightMSK(now)
		} else {
			cd := p.policy.Cooldown402
			if cd <= 0 {
				cd = 6 * time.Hour
			}
			target.cooldownUntil = now.Add(cd)
		}
		target.lastReason = "HTTP 402 (quota exhausted)"
		return true

	case http.StatusTooManyRequests: // 429 - RPS limit
		target.errors++
		cd := parseRetryAfter(retryAfterHeader, now)
		if cd <= 0 {
			cd = p.policy.Cooldown429
			if cd <= 0 {
				cd = 5 * time.Second
			}
		}
		target.cooldownUntil = now.Add(cd)
		target.lastReason = "HTTP 429 (rate limit)"
		return true

	default:
		return false
	}
}

func (p *Pool) Stats() []KeyStat {
	p.mu.Lock()
	defer p.mu.Unlock()

	now := p.nowFn()
	out := make([]KeyStat, 0, len(p.keys))
	for _, e := range p.keys {
		st := KeyStat{
			KeyMasked: maskKey(e.value),
			Status:    "active",
			Requests:  e.requests,
			Errors:    e.errors,
		}
		if !e.cooldownUntil.IsZero() && now.Before(e.cooldownUntil) {
			st.Status = "cooldown"
			st.CooldownUntil = e.cooldownUntil.UTC().Format(time.RFC3339)
			st.LastReason = e.lastReason
		}
		out = append(out, st)
	}
	return out
}

func maskKey(k string) string {
	n := len(k)
	if n <= 8 {
		return "****"
	}
	return k[:4] + "..." + k[n-4:]
}

// nextMidnightMSK returns 00:05 UTC+3 of the next calendar day in Moscow time.
func nextMidnightMSK(now time.Time) time.Time {
	msk := time.FixedZone("MSK", 3*3600)
	t := now.In(msk)
	nextDay := time.Date(t.Year(), t.Month(), t.Day()+1, 0, 5, 0, 0, msk)
	return nextDay.UTC()
}

func parseRetryAfter(header string, now time.Time) time.Duration {
	if header == "" {
		return 0
	}
	if secs, err := strconv.Atoi(header); err == nil && secs > 0 {
		return time.Duration(secs) * time.Second
	}
	if t, err := http.ParseTime(header); err == nil {
		if d := t.Sub(now); d > 0 {
			return d
		}
	}
	return 0
}
