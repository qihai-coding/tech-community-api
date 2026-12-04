package config

import (
	"strings"
	"testing"
)

func TestValidateCredentials(t *testing.T) {
	for _, tc := range []struct {
		name  string
		clear func(*Config)
		want  string
	}{
		{"configured", func(*Config) {}, ""},
		{"database", func(c *Config) { c.Database.Password = " " }, "DB_PASSWORD"},
		{"JWT", func(c *Config) { c.JWT.SecretKey = "" }, "JWT_SECRET"},
		{"MinIO access key", func(c *Config) { c.MinIO.AccessKeyID = "" }, "MINIO_ACCESS_KEY"},
		{"MinIO secret key", func(c *Config) { c.MinIO.SecretAccessKey = "" }, "MINIO_SECRET_KEY"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := &Config{}
			cfg.Database.Password = "synthetic-db-password"
			cfg.JWT.SecretKey = "synthetic-jwt-key"
			cfg.MinIO.AccessKeyID = "synthetic-minio-id"
			cfg.MinIO.SecretAccessKey = "synthetic-minio-key"
			tc.clear(cfg)
			err := cfg.ValidateCredentials()
			if tc.want == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected error naming %s, got %v", tc.want, err)
			}
		})
	}
}

func TestCredentialsFromEnvironmentOverridePublicTemplate(t *testing.T) {
	cfg := getDefaultConfig()
	if err := loadFromFile(cfg, "../../config.yaml"); err != nil {
		t.Fatal(err)
	}
	if cfg.Database.Password != "" || cfg.JWT.SecretKey != "" || cfg.MinIO.AccessKeyID != "" ||
		cfg.MinIO.SecretAccessKey != "" || cfg.Admin.DefaultPassword != "" || len(cfg.Admin.Usernames) != 0 {
		t.Fatal("public template includes credential material or administrator usernames")
	}

	t.Setenv("DB_PASSWORD", "synthetic-db-password")
	t.Setenv("JWT_SECRET", "synthetic-jwt-key")
	t.Setenv("MINIO_ACCESS_KEY", "synthetic-minio-id")
	t.Setenv("MINIO_SECRET_KEY", "synthetic-minio-key")
	t.Setenv("ADMIN_INITIAL_PASSWORD", "synthetic-admin-password")
	overrideWithEnvVars(cfg)

	if err := cfg.ValidateCredentials(); err != nil {
		t.Fatal(err)
	}
	if cfg.Admin.DefaultPassword != "synthetic-admin-password" {
		t.Fatal("initial administrator password was not read from the environment")
	}
}
