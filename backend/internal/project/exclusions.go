package project

import (
	"fmt"
	"path"
	"runtime"
	"strings"
)

var DefaultExcludedDirs = []string{
	".git", "node_modules", "vendor", "dist", "build", ".next", ".nuxt",
	"coverage", "__pycache__", ".venv", "bin", "obj",
}

var DefaultExcludedFilePatterns = []string{
	"*.tmp", "*.temp", "*.swp", "*.swo", "*~", ".DS_Store", "Thumbs.db",
	"desktop.ini", "~$*", ".~lock.*",
}

type Exclusions struct {
	custom   []string
	patterns []string
}

func NewExclusions(custom []string) (*Exclusions, error) {
	normalized, err := ValidateExclusions(custom)
	if err != nil {
		return nil, err
	}
	return &Exclusions{custom: normalized, patterns: normalized}, nil
}

func ValidateExclusions(custom []string) ([]string, error) {
	if len(custom) > 100 {
		return nil, fmt.Errorf("%w: trop de motifs d'exclusion (maximum 100)", ErrInvalid)
	}
	seen := make(map[string]struct{})
	clean := make([]string, 0, len(custom))
	for _, raw := range custom {
		pattern := strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
		if pattern == "" {
			continue
		}
		if len(pattern) > 160 {
			return nil, fmt.Errorf("%w: motif d'exclusion trop long", ErrInvalid)
		}
		if strings.HasPrefix(pattern, "/") || path.IsAbs(pattern) || filepathVolume(pattern) != "" {
			return nil, fmt.Errorf("%w: les exclusions doivent être relatives", ErrInvalid)
		}
		for _, segment := range strings.Split(pattern, "/") {
			if segment == ".." || segment == "." {
				return nil, fmt.Errorf("%w: traversée interdite dans une exclusion", ErrInvalid)
			}
		}
		for _, r := range pattern {
			if r < 0x20 || r == 0x7f {
				return nil, fmt.Errorf("%w: caractère de contrôle dans une exclusion", ErrInvalid)
			}
		}
		if _, ok := seen[pattern]; ok {
			continue
		}
		seen[pattern] = struct{}{}
		clean = append(clean, pattern)
	}
	return clean, nil
}

func filepathVolume(value string) string {
	if len(value) >= 2 && value[1] == ':' {
		return value[:2]
	}
	return ""
}

func (e *Exclusions) Custom() []string {
	if len(e.custom) == 0 {
		return []string{}
	}
	return append([]string(nil), e.custom...)
}

func (e *Exclusions) Excluded(relative string, isDir bool) bool {
	relative = strings.TrimPrefix(strings.ReplaceAll(relative, "\\", "/"), "./")
	if relative == "" || relative == "." {
		return false
	}
	base := path.Base(relative)
	if isDir {
		for _, excluded := range DefaultExcludedDirs {
			if strings.EqualFold(base, excluded) {
				return true
			}
		}
	}
	for _, pattern := range DefaultExcludedFilePatterns {
		if matched, _ := path.Match(pattern, base); matched {
			return true
		}
	}
	for _, pattern := range e.patterns {
		target := base
		if strings.Contains(pattern, "/") {
			target = relative
		}
		if matchPattern(pattern, target) {
			return true
		}
	}
	return false
}

func matchPattern(pattern, target string) bool {
	matched, err := path.Match(pattern, target)
	if err == nil && matched {
		return true
	}
	if runtime.GOOS == "windows" {
		matched, err = path.Match(strings.ToLower(pattern), strings.ToLower(target))
		return err == nil && matched
	}
	return false
}
