package project

import (
	"path/filepath"
	"strings"
)

type Kind string

const (
	KindTypeScript Kind = "typescript"
	KindJavaScript Kind = "javascript"
	KindGo         Kind = "go"
	KindPython     Kind = "python"
	KindPHP        Kind = "php"
	KindCSharp     Kind = "csharp"
	KindJava       Kind = "java"
	KindRust       Kind = "rust"
	KindC          Kind = "c"
	KindCPP        Kind = "cpp"
	KindJSON       Kind = "json"
	KindYAML       Kind = "yaml"
	KindMarkdown   Kind = "markdown"
	KindSQL        Kind = "sql"
	KindPowerShell Kind = "powershell"
	KindCSS        Kind = "css"
	KindHTML       Kind = "html"
	KindTerraform  Kind = "terraform"
	KindShell      Kind = "shell"
	KindOther      Kind = "other"
)

type FileTypeInfo struct {
	Kind     Kind
	Language string
}

var fileTypes = map[string]FileTypeInfo{
	".ts":     {KindTypeScript, "TypeScript"},
	".tsx":    {KindTypeScript, "TypeScript"},
	".mts":    {KindTypeScript, "TypeScript"},
	".cts":    {KindTypeScript, "TypeScript"},
	".js":     {KindJavaScript, "JavaScript"},
	".jsx":    {KindJavaScript, "JavaScript"},
	".mjs":    {KindJavaScript, "JavaScript"},
	".cjs":    {KindJavaScript, "JavaScript"},
	".go":     {KindGo, "Go"},
	".py":     {KindPython, "Python"},
	".pyi":    {KindPython, "Python"},
	".php":    {KindPHP, "PHP"},
	".cs":     {KindCSharp, "C#"},
	".java":   {KindJava, "Java"},
	".rs":     {KindRust, "Rust"},
	".c":      {KindC, "C"},
	".h":      {KindC, "C"},
	".cc":     {KindCPP, "C++"},
	".cpp":    {KindCPP, "C++"},
	".cxx":    {KindCPP, "C++"},
	".hpp":    {KindCPP, "C++"},
	".hh":     {KindCPP, "C++"},
	".hxx":    {KindCPP, "C++"},
	".json":   {KindJSON, "JSON"},
	".jsonc":  {KindJSON, "JSON"},
	".json5":  {KindJSON, "JSON"},
	".yaml":   {KindYAML, "YAML"},
	".yml":    {KindYAML, "YAML"},
	".md":     {KindMarkdown, "Markdown"},
	".mdx":    {KindMarkdown, "Markdown"},
	".sql":    {KindSQL, "SQL"},
	".ps1":    {KindPowerShell, "PowerShell"},
	".psm1":   {KindPowerShell, "PowerShell"},
	".psd1":   {KindPowerShell, "PowerShell"},
	".css":    {KindCSS, "CSS"},
	".scss":   {KindCSS, "CSS"},
	".sass":   {KindCSS, "CSS"},
	".less":   {KindCSS, "CSS"},
	".html":   {KindHTML, "HTML"},
	".htm":    {KindHTML, "HTML"},
	".tf":     {KindTerraform, "Terraform"},
	".tfvars": {KindTerraform, "Terraform"},
	".sh":     {KindShell, "Shell"},
	".bash":   {KindShell, "Shell"},
	".zsh":    {KindShell, "Shell"},
	".fish":   {KindShell, "Shell"},
}

var binaryExtensions = map[string]struct{}{
	".png": {}, ".jpg": {}, ".jpeg": {}, ".gif": {}, ".webp": {}, ".bmp": {},
	".ico": {}, ".tif": {}, ".tiff": {}, ".psd": {}, ".avif": {}, ".heic": {},
	".mp3": {}, ".wav": {}, ".flac": {}, ".ogg": {}, ".m4a": {}, ".aac": {},
	".mp4": {}, ".mkv": {}, ".mov": {}, ".avi": {}, ".webm": {}, ".wmv": {},
	".zip": {}, ".gz": {}, ".tgz": {}, ".bz2": {}, ".xz": {}, ".7z": {}, ".rar": {},
	".tar": {}, ".jar": {}, ".war": {}, ".class": {}, ".exe": {}, ".dll": {},
	".so": {}, ".dylib": {}, ".node": {}, ".wasm": {}, ".bin": {}, ".dat": {},
	".db": {}, ".sqlite": {}, ".sqlite3": {}, ".mdb": {}, ".pdf": {}, ".doc": {},
	".docx": {}, ".xls": {}, ".xlsx": {}, ".ppt": {}, ".pptx": {}, ".odt": {},
	".woff": {}, ".woff2": {}, ".ttf": {}, ".otf": {}, ".eot": {}, ".iso": {},
	".dmg": {}, ".msi": {}, ".deb": {}, ".rpm": {}, ".apk": {}, ".ipa": {},
	".pyc": {}, ".pyo": {}, ".o": {}, ".a": {}, ".lib": {}, ".pdb": {},
}

func DescribeFile(name string) FileTypeInfo {
	ext := strings.ToLower(filepath.Ext(name))
	info, ok := fileTypes[ext]
	if ok {
		return info
	}
	return FileTypeInfo{Kind: KindOther, Language: "Autre"}
}

func ExtensionOf(name string) string {
	return strings.ToLower(filepath.Ext(name))
}

func IsKnownBinary(name string) bool {
	_, ok := binaryExtensions[strings.ToLower(filepath.Ext(name))]
	return ok
}
