package intel

import (
	"go/ast"
	"go/parser"
	"go/token"
	"regexp"
	"strconv"
	"strings"
)

type rawSymbol struct {
	name, kind, container, signature, method string
	line, endLine                            int
	confidence                               float64
}

type rawImport struct {
	specifier, kind, method string
	line                    int
	confidence              float64
}

// Analyze extracts symbols and imports from one file using the best available
// strategy for its language. Go uses the standard library AST (exact syntax);
// every other provider is lexical and reports a lower confidence.
func Analyze(fileID, path, language, content string) Analysis {
	var symbols []rawSymbol
	var imports []rawImport
	switch language {
	case "Go":
		symbols, imports = analyzeGo(path, content)
	case "TypeScript", "JavaScript":
		symbols, imports = analyzeJSLike(content)
	case "Python":
		symbols, imports = analyzePython(content)
	case "PHP":
		symbols, imports = analyzePHP(content)
	case "C#":
		symbols, imports = analyzeCSharp(content)
	case "Java":
		symbols, imports = analyzeJava(content)
	case "Rust":
		symbols, imports = analyzeRust(content)
	case "C", "C++":
		symbols, imports = analyzeC(content)
	case "SQL":
		symbols = analyzeSQL(content)
	case "PowerShell":
		symbols = analyzePowerShell(content)
	}
	analysis := Analysis{
		FileID: fileID, Path: path, Language: language,
		ContentHash: Hash(content), ParserVersion: ParserVersion,
	}
	for _, symbol := range symbols {
		analysis.Symbols = append(analysis.Symbols, Symbol{
			Name: symbol.name, Kind: symbol.kind, Language: language,
			Line: symbol.line, EndLine: symbol.endLine, Container: symbol.container,
			Signature: symbol.signature, Method: symbol.method, Confidence: symbol.confidence,
		})
	}
	for _, imp := range imports {
		analysis.Imports = append(analysis.Imports, Import{
			Specifier: imp.specifier, Kind: imp.kind, Line: imp.line,
			Method: imp.method, Confidence: imp.confidence,
		})
	}
	return analysis
}

func analyzeGo(path, content string) ([]rawSymbol, []rawImport) {
	fset := token.NewFileSet()
	parsed, err := parser.ParseFile(fset, path, content, parser.SkipObjectResolution)
	if err != nil {
		return nil, nil
	}
	var symbols []rawSymbol
	var imports []rawImport
	line := func(pos token.Pos) int { return fset.Position(pos).Line }
	for _, spec := range parsed.Imports {
		value, unquoteErr := strconv.Unquote(spec.Path.Value)
		if unquoteErr != nil {
			continue
		}
		imports = append(imports, rawImport{
			specifier: value, kind: "import", method: "go-ast", line: line(spec.Pos()), confidence: 0.98,
		})
	}
	for _, declaration := range parsed.Decls {
		switch decl := declaration.(type) {
		case *ast.FuncDecl:
			container := ""
			kind := "function"
			if decl.Recv != nil && len(decl.Recv.List) > 0 {
				container = receiverName(decl.Recv.List[0].Type)
				kind = "method"
			}
			symbols = append(symbols, rawSymbol{
				name: decl.Name.Name, kind: kind, container: container,
				line: line(decl.Pos()), endLine: line(decl.End()), method: "go-ast",
				confidence: 0.98, signature: firstLine(decl.Pos(), decl.End(), fset, content),
			})
		case *ast.GenDecl:
			for _, spec := range decl.Specs {
				switch typed := spec.(type) {
				case *ast.TypeSpec:
					kind := "type"
					switch typed.Type.(type) {
					case *ast.StructType:
						kind = "struct"
					case *ast.InterfaceType:
						kind = "interface"
					}
					symbols = append(symbols, rawSymbol{
						name: typed.Name.Name, kind: kind, line: line(typed.Pos()), endLine: line(typed.End()),
						method: "go-ast", confidence: 0.98, signature: "type " + typed.Name.Name,
					})
				case *ast.ValueSpec:
					kind := "variable"
					if decl.Tok == token.CONST {
						kind = "const"
					}
					for _, name := range typed.Names {
						symbols = append(symbols, rawSymbol{
							name: name.Name, kind: kind, line: line(name.Pos()), endLine: line(name.End()),
							method: "go-ast", confidence: 0.95,
						})
					}
				}
			}
		}
	}
	return symbols, imports
}

func receiverName(expr ast.Expr) string {
	switch typed := expr.(type) {
	case *ast.StarExpr:
		return receiverName(typed.X)
	case *ast.Ident:
		return typed.Name
	case *ast.IndexExpr:
		return receiverName(typed.X)
	case *ast.IndexListExpr:
		return receiverName(typed.X)
	default:
		return ""
	}
}

func firstLine(pos, end token.Pos, fset *token.FileSet, content string) string {
	start := fset.Position(pos).Offset
	finish := fset.Position(end).Offset
	if start < 0 || start >= len(content) {
		return ""
	}
	if finish > len(content) {
		finish = len(content)
	}
	text := content[start:finish]
	if newline := strings.IndexByte(text, '\n'); newline >= 0 {
		text = text[:newline]
	}
	return truncate(strings.TrimSpace(text), 140)
}

var (
	jsImportFrom = regexp.MustCompile(`(?m)^\s*(?:import|export)\s+(?:[^"'\n]*?\s+from\s+)?["']([^"']+)["']`)
	jsRequire    = regexp.MustCompile(`(?m)require\s*\(\s*["']([^"']+)["']\s*\)`)
	jsDynamic    = regexp.MustCompile(`(?m)import\s*\(\s*["']([^"']+)["']\s*\)`)
	jsDecl       = regexp.MustCompile(`^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(function|class|interface|enum|type|namespace)\s+([A-Za-z_$][\w$]*)`)
	jsVar        = regexp.MustCompile(`^\s*(?:export\s+)?(const|let|var)\s+([A-Za-z_$][\w$]*)`)

	pyClass    = regexp.MustCompile(`^(\s*)class\s+([A-Za-z_]\w*)`)
	pyFunction = regexp.MustCompile(`^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)`)
	pyImport   = regexp.MustCompile(`^\s*import\s+(.+)`)
	pyFrom     = regexp.MustCompile(`^\s*from\s+([.\w]+)\s+import\s+`)

	phpDecl      = regexp.MustCompile(`^\s*(?:abstract\s+|final\s+)?(class|interface|trait|enum|function)\s+([A-Za-z_]\w*)`)
	phpUse       = regexp.MustCompile(`^\s*use\s+([^;]+);`)
	phpNamespace = regexp.MustCompile(`^\s*namespace\s+([^;{]+)`)

	csDecl   = regexp.MustCompile(`^\s*(?:(?:public|private|protected|internal|static|abstract|sealed|partial)\s+)*(class|interface|struct|record|enum)\s+([A-Za-z_]\w*)`)
	csMethod = regexp.MustCompile(`^\s*(?:(?:public|private|protected|internal|static|virtual|override|async|sealed|extern)\s+)+[\w<>\[\],.?]+\s+([A-Za-z_]\w*)\s*\(`)
	csUsing  = regexp.MustCompile(`^\s*using\s+(?:static\s+)?([\w.]+)\s*;`)

	javaDecl   = regexp.MustCompile(`^\s*(?:(?:public|private|protected|static|final|abstract|sealed)\s+)*(class|interface|enum|record)\s+([A-Za-z_]\w*)`)
	javaMethod = regexp.MustCompile(`^\s*(?:(?:public|private|protected|static|final|abstract|synchronized|native|default)\s+)+[\w<>\[\],.?]+\s+([A-Za-z_]\w*)\s*\(`)
	javaImport = regexp.MustCompile(`^\s*(?:package|import)\s+([\w.]+)\s*;`)

	rustDecl = regexp.MustCompile(`^\s*(?:pub(?:\([^)]*\))?\s+)?(fn|struct|enum|trait|type|mod)\s+([A-Za-z_]\w*)`)
	rustUse  = regexp.MustCompile(`^\s*(?:pub\s+)?use\s+([^;]+);`)

	cDecl     = regexp.MustCompile(`^\s*(class|struct|union|enum)\s+([A-Za-z_]\w*)`)
	cInclude  = regexp.MustCompile(`^\s*#\s*include\s*([<"])([^>"]+)[>"]`)
	cFunction = regexp.MustCompile(`^[A-Za-z_]\w*$`)

	sqlDecl = regexp.MustCompile(`(?i)^\s*create\s+(?:or\s+replace\s+)?(table|view|function|procedure|trigger)\s+(?:if\s+not\s+exists\s+)?["'` + "`" + `]?([\w.]+)`)
	psFn    = regexp.MustCompile(`(?i)^\s*function\s+([A-Za-z_]\w*)`)
	psCls   = regexp.MustCompile(`(?i)^\s*class\s+([A-Za-z_]\w*)`)
)

func analyzeJSLike(content string) ([]rawSymbol, []rawImport) {
	var symbols []rawSymbol
	var imports []rawImport
	for _, pair := range []struct {
		regex *regexp.Regexp
		kind  string
	}{{jsImportFrom, "import"}, {jsRequire, "require"}, {jsDynamic, "import"}} {
		for _, match := range pair.regex.FindAllStringSubmatchIndex(content, -1) {
			if len(match) < 4 {
				continue
			}
			imports = append(imports, rawImport{
				specifier: content[match[2]:match[3]], kind: pair.kind,
				line: lineAt(content, match[0]), method: "lexical", confidence: 0.62,
			})
		}
	}
	lines := strings.Split(content, "\n")
	for indexValue, line := range lines {
		trimmed := strings.TrimSpace(line)
		if skipLine(trimmed) {
			continue
		}
		if match := jsDecl.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{
				name: match[2], kind: match[1], line: indexValue + 1,
				endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.62,
				signature: truncate(trimmed, 140),
			})
			continue
		}
		if match := jsVar.FindStringSubmatch(line); match != nil {
			kind := "variable"
			if match[1] == "const" {
				kind = "const"
			}
			symbols = append(symbols, rawSymbol{
				name: match[2], kind: kind, line: indexValue + 1, endLine: indexValue + 1,
				method: "lexical", confidence: 0.52,
			})
		}
	}
	return symbols, imports
}

func analyzePython(content string) ([]rawSymbol, []rawImport) {
	var symbols []rawSymbol
	var imports []rawImport
	lines := strings.Split(content, "\n")
	type scope struct {
		indent int
		name   string
	}
	var classes []scope
	for indexValue, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " \t"))
		for len(classes) > 0 && classes[len(classes)-1].indent >= indent {
			classes = classes[:len(classes)-1]
		}
		if match := pyClass.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{
				name: match[2], kind: "class", line: indexValue + 1,
				endLine: pythonBlockEnd(lines, indexValue, indent), method: "indentation",
				confidence: 0.8, signature: truncate(trimmed, 140),
			})
			classes = append(classes, scope{indent: indent, name: match[2]})
			continue
		}
		if match := pyFunction.FindStringSubmatch(line); match != nil {
			container := ""
			if len(classes) > 0 {
				container = classes[len(classes)-1].name
			}
			kind := "function"
			if container != "" {
				kind = "method"
			}
			symbols = append(symbols, rawSymbol{
				name: match[2], kind: kind, container: container, line: indexValue + 1,
				endLine: pythonBlockEnd(lines, indexValue, indent), method: "indentation",
				confidence: 0.8, signature: truncate(trimmed, 140),
			})
			continue
		}
		if match := pyFrom.FindStringSubmatch(line); match != nil {
			imports = append(imports, rawImport{specifier: match[1], kind: "from", line: indexValue + 1, method: "indentation", confidence: 0.8})
			continue
		}
		if match := pyImport.FindStringSubmatch(line); match != nil {
			for _, value := range strings.Split(match[1], ",") {
				if value = strings.TrimSpace(value); value != "" {
					imports = append(imports, rawImport{specifier: value, kind: "import", line: indexValue + 1, method: "indentation", confidence: 0.8})
				}
			}
		}
	}
	return symbols, imports
}

func analyzePHP(content string) ([]rawSymbol, []rawImport) {
	var symbols []rawSymbol
	var imports []rawImport
	lines := strings.Split(content, "\n")
	for indexValue, line := range lines {
		trimmed := strings.TrimSpace(line)
		if skipLine(trimmed) {
			continue
		}
		if match := phpNamespace.FindStringSubmatch(line); match != nil {
			imports = append(imports, rawImport{specifier: strings.TrimSpace(match[1]), kind: "namespace", line: indexValue + 1, method: "lexical", confidence: 0.7})
		}
		if match := phpUse.FindStringSubmatch(line); match != nil {
			for _, value := range strings.Split(match[1], ",") {
				if value = strings.TrimSpace(value); value != "" {
					imports = append(imports, rawImport{specifier: value, kind: "use", line: indexValue + 1, method: "lexical", confidence: 0.7})
				}
			}
		}
		if match := phpDecl.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[2], kind: match[1], line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.7, signature: truncate(trimmed, 140)})
		}
	}
	return symbols, imports
}

func analyzeCSharp(content string) ([]rawSymbol, []rawImport) {
	var symbols []rawSymbol
	var imports []rawImport
	lines := strings.Split(content, "\n")
	for indexValue, line := range lines {
		trimmed := strings.TrimSpace(line)
		if skipLine(trimmed) {
			continue
		}
		if match := csUsing.FindStringSubmatch(line); match != nil {
			imports = append(imports, rawImport{specifier: match[1], kind: "using", line: indexValue + 1, method: "lexical", confidence: 0.75})
			continue
		}
		if match := csDecl.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[2], kind: match[1], line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.7, signature: truncate(trimmed, 140)})
		} else if match := csMethod.FindStringSubmatch(line); match != nil && !strings.HasPrefix(trimmed, "return") {
			symbols = append(symbols, rawSymbol{name: match[1], kind: "method", line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.55, signature: truncate(trimmed, 140)})
		}
	}
	return symbols, imports
}

func analyzeJava(content string) ([]rawSymbol, []rawImport) {
	var symbols []rawSymbol
	var imports []rawImport
	lines := strings.Split(content, "\n")
	for indexValue, line := range lines {
		trimmed := strings.TrimSpace(line)
		if skipLine(trimmed) {
			continue
		}
		if strings.HasPrefix(trimmed, "package ") || strings.HasPrefix(trimmed, "import ") {
			if match := javaImport.FindStringSubmatch(line); match != nil {
				imports = append(imports, rawImport{specifier: match[1], kind: "import", line: indexValue + 1, method: "lexical", confidence: 0.78})
			}
			continue
		}
		if match := javaDecl.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[2], kind: match[1], line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.72, signature: truncate(trimmed, 140)})
		} else if match := javaMethod.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[1], kind: "method", line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.55, signature: truncate(trimmed, 140)})
		}
	}
	return symbols, imports
}

func analyzeRust(content string) ([]rawSymbol, []rawImport) {
	var symbols []rawSymbol
	var imports []rawImport
	lines := strings.Split(content, "\n")
	for indexValue, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "//") {
			continue
		}
		if match := rustUse.FindStringSubmatch(line); match != nil {
			imports = append(imports, rawImport{specifier: strings.TrimSpace(match[1]), kind: "use", line: indexValue + 1, method: "lexical", confidence: 0.72})
		}
		if match := rustDecl.FindStringSubmatch(line); match != nil {
			kind := match[1]
			if kind == "fn" {
				kind = "function"
			}
			symbols = append(symbols, rawSymbol{name: match[2], kind: kind, line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.7, signature: truncate(trimmed, 140)})
		}
	}
	return symbols, imports
}

func analyzeC(content string) ([]rawSymbol, []rawImport) {
	var symbols []rawSymbol
	var imports []rawImport
	lines := strings.Split(content, "\n")
	for indexValue, line := range lines {
		trimmed := strings.TrimSpace(line)
		if match := cInclude.FindStringSubmatch(line); match != nil {
			kind := "include"
			if match[1] == "<" {
				kind = "include-system"
			}
			imports = append(imports, rawImport{specifier: match[2], kind: kind, line: indexValue + 1, method: "lexical", confidence: 0.82})
			continue
		}
		if match := cDecl.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[2], kind: match[1], line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.6, signature: truncate(trimmed, 140)})
			continue
		}
		if skipLine(trimmed) || strings.HasPrefix(trimmed, "#") {
			continue
		}
		index := strings.Index(line, "(")
		if index <= 0 || !strings.HasSuffix(trimmed, "{") {
			continue
		}
		for _, keyword := range []string{"if ", "for ", "while ", "switch ", "return ", "else", "do "} {
			if strings.HasPrefix(trimmed, keyword) {
				index = -1
				break
			}
		}
		if index <= 0 {
			continue
		}
		fields := strings.Fields(strings.TrimSpace(line[:index]))
		if len(fields) == 0 {
			continue
		}
		if name := fields[len(fields)-1]; cFunction.MatchString(name) {
			symbols = append(symbols, rawSymbol{name: name, kind: "function", line: indexValue + 1, endLine: braceEnd(lines, indexValue), method: "lexical", confidence: 0.5, signature: truncate(trimmed, 140)})
		}
	}
	return symbols, imports
}

func analyzeSQL(content string) []rawSymbol {
	var symbols []rawSymbol
	for index, line := range strings.Split(content, "\n") {
		if match := sqlDecl.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[2], kind: match[1], line: index + 1, endLine: index + 1, method: "lexical", confidence: 0.65, signature: truncate(strings.TrimSpace(line), 140)})
		}
	}
	return symbols
}

func analyzePowerShell(content string) []rawSymbol {
	var symbols []rawSymbol
	lines := strings.Split(content, "\n")
	for index, line := range lines {
		if match := psFn.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[1], kind: "function", line: index + 1, endLine: braceEnd(lines, index), method: "lexical", confidence: 0.72, signature: truncate(strings.TrimSpace(line), 140)})
		} else if match := psCls.FindStringSubmatch(line); match != nil {
			symbols = append(symbols, rawSymbol{name: match[1], kind: "class", line: index + 1, endLine: braceEnd(lines, index), method: "lexical", confidence: 0.65, signature: truncate(strings.TrimSpace(line), 140)})
		}
	}
	return symbols
}

func skipLine(trimmed string) bool {
	return trimmed == "" || strings.HasPrefix(trimmed, "//") || strings.HasPrefix(trimmed, "*") || strings.HasPrefix(trimmed, "/*")
}

// braceEnd returns the 1-based line where the block opened at start closes.
// It is a bounded heuristic: unparsable input returns the start line.
func braceEnd(lines []string, start int) int {
	depth := 0
	seen := false
	limit := start + 2000
	if limit > len(lines) {
		limit = len(lines)
	}
	for index := start; index < limit; index++ {
		for _, value := range lines[index] {
			switch value {
			case '{':
				depth++
				seen = true
			case '}':
				depth--
				if seen && depth <= 0 {
					return index + 1
				}
			}
		}
	}
	return start + 1
}

func pythonBlockEnd(lines []string, start, indent int) int {
	end := start + 1
	for index := start + 1; index < len(lines); index++ {
		line := lines[index]
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		current := len(line) - len(strings.TrimLeft(line, " \t"))
		if current <= indent {
			break
		}
		end = index + 1
	}
	return end
}

func lineAt(content string, offset int) int {
	if offset <= 0 {
		return 1
	}
	if offset > len(content) {
		offset = len(content)
	}
	return strings.Count(content[:offset], "\n") + 1
}

func truncate(value string, max int) string {
	value = strings.TrimSpace(value)
	if len(value) <= max {
		return value
	}
	return value[:max-1] + "…"
}
