package config

import (
	"fmt"
	"os"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

// Duration supports YAML strings like "0", "72h", "30m", "7d" or integer seconds.
type Duration time.Duration

func (d *Duration) UnmarshalYAML(value *yaml.Node) error {
	var raw string
	if err := value.Decode(&raw); err != nil {
		return fmt.Errorf("invalid duration %q: %w", value.Value, err)
	}
	raw = strings.TrimSpace(raw)
	if raw == "" || raw == "0" || strings.EqualFold(raw, "forever") || strings.EqualFold(raw, "eternal") {
		*d = 0
		return nil
	}
	// Support "Nd" suffix for days (e.g. "7d", "30d")
	if strings.HasSuffix(raw, "d") {
		daysStr := strings.TrimSuffix(raw, "d")
		var days int
		if _, err := fmt.Sscanf(daysStr, "%d", &days); err == nil && days >= 0 {
			*d = Duration(time.Duration(days) * 24 * time.Hour)
			return nil
		}
	}
	parsed, err := time.ParseDuration(raw)
	if err != nil {
		return fmt.Errorf("invalid duration %q: %w", raw, err)
	}
	if parsed < 0 {
		return fmt.Errorf("duration cannot be negative: %q", raw)
	}
	*d = Duration(parsed)
	return nil
}

func (d Duration) Std() time.Duration {
	return time.Duration(d)
}

type Config struct {
	Server    ServerConfig    `yaml:"server"`
	RateLimit RateLimitConfig `yaml:"rate_limit"`
	Cache     CacheConfig     `yaml:"cache"`
	Sources   SourcesConfig   `yaml:"sources"`
}

type ServerConfig struct {
	Listen          string   `yaml:"listen"`
	ReadTimeout     Duration `yaml:"read_timeout"`
	WriteTimeout    Duration `yaml:"write_timeout"`
	UpstreamTimeout Duration `yaml:"upstream_timeout"`
	ClientToken     string   `yaml:"client_token"`
	AdminToken      string   `yaml:"admin_token"`
	TrustProxy      bool     `yaml:"trust_proxy"`
	DNSOverHTTPS    string   `yaml:"dns_over_https"`
}
type RateLimitConfig struct {
	Enabled      bool    `yaml:"enabled"`
	RPS          float64 `yaml:"rps"`
	Burst        int     `yaml:"burst"`
	RefreshRPS   float64 `yaml:"refresh_rps"`
	RefreshBurst int     `yaml:"refresh_burst"`
}

type CacheConfig struct {
	DBPath           string   `yaml:"db_path"`
	Compress         bool     `yaml:"compress"`
	DetailsTTL       Duration `yaml:"details_ttl"`
	SearchTTL        Duration `yaml:"search_ttl"`
	AllowRefresh     bool     `yaml:"allow_refresh"`
	CacheEmptySearch bool     `yaml:"cache_empty_search"`
	StaleIfError     bool     `yaml:"stale_if_error"`
}

type SourcesConfig struct {
	TMDB TMDBConfig `yaml:"tmdb"`
	KP   KPConfig   `yaml:"kp"`
}

type TMDBConfig struct {
	Enabled     bool             `yaml:"enabled"`
	BaseURL     string           `yaml:"base_url"`
	APIKeys     []string         `yaml:"api_keys"`
	Cooldown429 Duration         `yaml:"cooldown_429"`
	Cooldown401 Duration         `yaml:"cooldown_401"`
	ImageProxy  ImageProxyConfig `yaml:"image_proxy"`
}

type ImageProxyConfig struct {
	Enabled   bool   `yaml:"enabled"`
	BaseURL   string `yaml:"base_url"`
	CacheDir  string `yaml:"cache_dir"`
	MaxSizeMB int64  `yaml:"max_size_mb"`
}

type KPConfig struct {
	Enabled              bool     `yaml:"enabled"`
	BaseURL              string   `yaml:"base_url"`
	APIKeys              []string `yaml:"api_keys"`
	Cooldown402          Duration `yaml:"cooldown_402"`
	Cooldown402Midnight  bool     `yaml:"cooldown_402_until_midnight_msk"`
	Cooldown429          Duration `yaml:"cooldown_429"`
	Cooldown401          Duration `yaml:"cooldown_401"`
}

func Default() *Config {
	return &Config{
		Server: ServerConfig{
			Listen:          ":8080",
			ReadTimeout:     Duration(15 * time.Second),
			WriteTimeout:    Duration(30 * time.Second),
			UpstreamTimeout: Duration(12 * time.Second),
			TrustProxy:      true,
		},
		RateLimit: RateLimitConfig{
			Enabled:      true,
			RPS:          5,
			Burst:        20,
			RefreshRPS:   0.2,
			RefreshBurst: 2,
		},
		Cache: CacheConfig{
			DBPath:           "./data/cache.db",
			Compress:         true,
			DetailsTTL:       0, // eternal
			SearchTTL:        0, // eternal (configurable, e.g. "72h")
			AllowRefresh:     true,
			CacheEmptySearch: false,
			StaleIfError:     true,
		},
		Sources: SourcesConfig{
			TMDB: TMDBConfig{
				Enabled:     true,
				BaseURL:     "https://api.themoviedb.org/3",
				Cooldown429: Duration(5 * time.Second),
				Cooldown401: Duration(24 * time.Hour),
				ImageProxy: ImageProxyConfig{
					Enabled:   true,
					BaseURL:   "https://image.tmdb.org/t/p",
					CacheDir:  "./data/images",
					MaxSizeMB: 1024,
				},
			},
			KP: KPConfig{
				Enabled:             true,
				BaseURL:             "https://kinopoiskapiunofficial.tech/api",
				Cooldown402:         Duration(6 * time.Hour),
				Cooldown402Midnight: true,
				Cooldown429:         Duration(5 * time.Second),
				Cooldown401:         Duration(24 * time.Hour),
			},
		},
	}
}

func Load(path string) (*Config, error) {
	cfg := Default()
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config %s: %w", path, err)
	}
	if err := yaml.Unmarshal(data, cfg); err != nil {
		return nil, fmt.Errorf("parse config %s: %w", path, err)
	}
	cfg.normalize()
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	return cfg, nil
}

func (c *Config) normalize() {
	c.Sources.TMDB.BaseURL = strings.TrimRight(strings.TrimSpace(c.Sources.TMDB.BaseURL), "/")
	c.Sources.TMDB.ImageProxy.BaseURL = strings.TrimRight(strings.TrimSpace(c.Sources.TMDB.ImageProxy.BaseURL), "/")
	c.Sources.KP.BaseURL = strings.TrimRight(strings.TrimSpace(c.Sources.KP.BaseURL), "/")
	c.Sources.TMDB.APIKeys = cleanKeys(c.Sources.TMDB.APIKeys)
	c.Sources.KP.APIKeys = cleanKeys(c.Sources.KP.APIKeys)
	c.Server.ClientToken = strings.TrimSpace(c.Server.ClientToken)
	c.Server.AdminToken = strings.TrimSpace(c.Server.AdminToken)
	c.Server.DNSOverHTTPS = strings.TrimSpace(c.Server.DNSOverHTTPS)
}
func cleanKeys(in []string) []string {
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, k := range in {
		k = strings.TrimSpace(k)
		if k == "" {
			continue
		}
		if _, dup := seen[k]; dup {
			continue
		}
		seen[k] = struct{}{}
		out = append(out, k)
	}
	return out
}

func (c *Config) validate() error {
	if strings.TrimSpace(c.Server.Listen) == "" {
		return fmt.Errorf("server.listen is required")
	}
	if strings.TrimSpace(c.Cache.DBPath) == "" {
		return fmt.Errorf("cache.db_path is required")
	}
	if c.RateLimit.Enabled {
		if c.RateLimit.RPS <= 0 {
			return fmt.Errorf("rate_limit.rps must be > 0")
		}
		if c.RateLimit.Burst <= 0 {
			return fmt.Errorf("rate_limit.burst must be > 0")
		}
	}
	return nil
}
