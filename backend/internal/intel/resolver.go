package intel

import (
	"path"
	"strings"
)

// FileRef is the minimal snapshot metadata needed to resolve imports.
type FileRef struct {
	ID       string
	Path     string
	Language string
}

// Dependency is one resolved or unresolved import edge.
type Dependency struct {
	FromFileID string  `json:"fromFileId"`
	FromPath   string  `json:"fromPath"`
	Specifier  string  `json:"specifier"`
	Kind       string  `json:"kind"`
	Line       int     `json:"line"`
	ToFileID   string  `json:"toFileId,omitempty"`
	ToPath     string  `json:"toPath,omitempty"`
	TargetKind string  `json:"targetKind"`
	External   bool    `json:"external"`
	Resolved   bool    `json:"resolved"`
	Reason     string  `json:"reason,omitempty"`
	Confidence float64 `json:"confidence"`
	Resolution float64 `json:"resolutionConfidence"`
	Method     string  `json:"method"`
}

// ResolveImports maps raw import specifiers onto project files. It never
// invents an edge: unresolved and external imports are returned as such.
func ResolveImports(files []FileRef, entries []StoredImport) []Dependency {
	byPath := make(map[string]FileRef, len(files))
	byBase := make(map[string][]FileRef, len(files))
	dirs := make(map[string]struct{}, len(files))
	languageOf := make(map[string]string, len(files))
	for _, file := range files {
		byPath[file.Path] = file
		base := path.Base(file.Path)
		byBase[base] = append(byBase[base], file)
		languageOf[file.ID] = file.Language
		dir := path.Dir(file.Path)
		for {
			dirs[dir] = struct{}{}
			if dir == "." || dir == "/" || dir == "" {
				break
			}
			dir = path.Dir(dir)
		}
	}
	dependencies := make([]Dependency, 0, len(entries))
	for _, entry := range entries {
		dependency := Dependency{
			FromFileID: entry.FileID,
			FromPath:   entry.Path,
			Specifier:  entry.Specifier,
			Kind:       entry.Kind,
			Line:       entry.Line,
			Method:     entry.Method,
			Confidence: entry.Confidence,
		}
		resolve(&dependency, byPath, byBase, dirs, languageOf[entry.FileID])
		dependencies = append(dependencies, dependency)
	}
	return dependencies
}

func resolve(dependency *Dependency, byPath map[string]FileRef, byBase map[string][]FileRef, dirs map[string]struct{}, language string) {
	specifier := strings.TrimSpace(dependency.Specifier)
	if specifier == "" {
		dependency.TargetKind = "unresolved"
		dependency.Reason = "empty"
		return
	}
	// C/C++ include paths follow compiler search rules, not package rules.
	// They are handled before the generic external check so that a project
	// header is never mistaken for a system package.
	if (language == "C" || language == "C++") && isCInclude(dependency.Kind) {
		resolveCInclude(dependency, byPath, byBase)
		return
	}
	if isExternalSpecifier(specifier, language) {
		dependency.TargetKind = "external"
		dependency.External = true
		dependency.Reason = "package"
		dependency.Resolution = 0.9
		if matched := matchDirectory(specifier, dirs, language != "Go"); matched != "" {
			dependency.ToPath = matched
			dependency.TargetKind = "package"
			dependency.External = false
			dependency.Reason = "package"
			dependency.Resolved = false
			dependency.Resolution = 0.5
			return
		}
		return
	}
	if dependency.FromPath != "" && isRelative(specifier) {
		base := path.Clean(path.Join(path.Dir(dependency.FromPath), specifier))
		base = strings.TrimPrefix(base, "/")
		if file, ok := lookupFile(base, byPath); ok {
			dependency.ToFileID = file.ID
			dependency.ToPath = file.Path
			dependency.TargetKind = "file"
			dependency.Resolved = true
			dependency.Resolution = 0.95
			return
		}
		dependency.TargetKind = "unresolved"
		dependency.Reason = "missing"
		dependency.Resolution = 0
		return
	}
	if matched := matchDirectory(specifier, dirs, language == "Python"); matched != "" {
		dependency.ToPath = matched
		dependency.TargetKind = "package"
		dependency.Resolved = true
		dependency.Resolution = 0.55
		return
	}
	if file, ok := lookupFile(strings.ReplaceAll(strings.TrimPrefix(specifier, "/"), ".", "/"), byPath); ok {
		dependency.ToFileID = file.ID
		dependency.ToPath = file.Path
		dependency.TargetKind = "file"
		dependency.Resolved = true
		dependency.Resolution = 0.6
		return
	}
	dependency.TargetKind = "unresolved"
	dependency.Reason = "unsupported"
}

func isRelative(specifier string) bool {
	return strings.HasPrefix(specifier, "./") || strings.HasPrefix(specifier, "../") ||
		strings.HasPrefix(specifier, ".") || strings.HasPrefix(specifier, "/")
}

func isExternalSpecifier(specifier, language string) bool {
	switch language {
	case "Go":
		return true
	case "TypeScript", "JavaScript":
		return !isRelative(specifier)
	case "Python":
		return !strings.HasPrefix(specifier, ".") && !strings.Contains(specifier, "/")
	case "PHP", "C#", "Rust", "C", "C++":
		return true
	default:
		return true
	}
}

func matchDirectory(specifier string, dirs map[string]struct{}, replaceDots bool) string {
	cleaned := strings.TrimPrefix(specifier, "/")
	if replaceDots {
		cleaned = strings.ReplaceAll(cleaned, ".", "/")
	}
	cleaned = strings.TrimSuffix(cleaned, "/")
	if cleaned == "" {
		return ""
	}
	best := ""
	for dir := range dirs {
		if dir == cleaned || strings.HasSuffix(cleaned, "/"+dir) {
			if len(dir) > len(best) {
				best = dir
			}
		}
	}
	return best
}

var extensions = []string{
	".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".php", ".go",
	".h", ".hpp", ".hh", ".hxx", ".c", ".cc", ".cpp", ".cxx", ".m", ".mm",
}

func lookupFile(base string, byPath map[string]FileRef) (FileRef, bool) {
	base = strings.TrimSuffix(base, "/")
	if file, ok := byPath[base]; ok {
		return file, true
	}
	for _, extension := range extensions {
		if file, ok := byPath[base+extension]; ok {
			return file, true
		}
	}
	for _, extension := range extensions {
		if file, ok := byPath[base+"/index"+extension]; ok {
			return file, true
		}
	}
	if file, ok := byPath[base+"/__init__.py"]; ok {
		return file, true
	}
	return FileRef{}, false
}

// isCInclude reports whether the raw import is a C/C++ preprocessor include.
func isCInclude(kind string) bool {
	return kind == "include" || kind == "include-system"
}

// resolveCInclude resolves quoted and angle-bracket includes against the
// project. Quoted includes are searched next to the source first; all
// includes then walk the ancestor directories and the common include roots.
// A unique basename match is kept as a probable relation, never as certain.
func resolveCInclude(dependency *Dependency, byPath map[string]FileRef, byBase map[string][]FileRef) {
	specifier := strings.TrimSpace(dependency.Specifier)
	if specifier == "" {
		dependency.TargetKind = "unresolved"
		dependency.Reason = "empty"
		return
	}
	local := dependency.Kind == "include"
	clean := strings.TrimPrefix(path.Clean(specifier), "/")
	if clean == "." || clean == "" {
		dependency.TargetKind = "unresolved"
		dependency.Reason = "empty"
		return
	}

	type candidate struct {
		value      string
		resolution float64
		reason     string
	}
	candidates := make([]candidate, 0, 12)
	fromDir := path.Dir(dependency.FromPath)
	if local {
		candidates = append(candidates, candidate{
			value:      path.Join(fromDir, clean),
			resolution: 0.95,
			reason:     "relative",
		})
	}
	for dir := fromDir; ; dir = path.Dir(dir) {
		candidates = append(candidates, candidate{
			value:      path.Join(dir, clean),
			resolution: 0.9,
			reason:     "ancestor",
		})
		if dir == "." || dir == "/" || dir == "" {
			break
		}
	}
	for _, root := range []string{"include", "src", "inc", "headers"} {
		candidates = append(candidates, candidate{
			value:      path.Join(root, clean),
			resolution: 0.84,
			reason:     "include-root",
		})
	}

	seen := make(map[string]struct{}, len(candidates))
	for _, entry := range candidates {
		value := strings.TrimPrefix(path.Clean(entry.value), "/")
		if value == "" || value == "." {
			continue
		}
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		if file, ok := lookupFile(value, byPath); ok {
			setResolvedFile(dependency, file, entry.resolution, entry.reason)
			return
		}
	}

	// Header-only include roots are common (for example -Iinclude). A unique
	// or clearly preferred basename match is useful but deliberately probable.
	if matches := byBase[path.Base(clean)]; len(matches) > 0 {
		best := matches[0]
		bestScore := -1
		for _, file := range matches {
			score := 0
			if file.Path == clean || strings.HasSuffix(file.Path, "/"+clean) {
				score += 2
			}
			if strings.HasPrefix(file.Path, "include/") || strings.HasPrefix(file.Path, "inc/") {
				score++
			}
			if score > bestScore || (score == bestScore && len(file.Path) < len(best.Path)) {
				best = file
				bestScore = score
			}
		}
		setResolvedFile(dependency, best, 0.6, "basename")
		return
	}

	if !local {
		dependency.TargetKind = "external"
		dependency.External = true
		dependency.Reason = "system"
		dependency.Resolution = 0.8
		return
	}
	dependency.TargetKind = "unresolved"
	dependency.Reason = "missing"
	dependency.Resolution = 0
}

func setResolvedFile(dependency *Dependency, file FileRef, resolution float64, reason string) {
	dependency.ToFileID = file.ID
	dependency.ToPath = file.Path
	dependency.TargetKind = "file"
	dependency.Resolved = true
	dependency.Reason = reason
	dependency.Resolution = resolution
}
