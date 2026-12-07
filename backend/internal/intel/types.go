package intel

const ParserVersion = "codemap-intel-v2"

type Symbol struct {
	Name       string  `json:"name"`
	Kind       string  `json:"kind"`
	Language   string  `json:"language"`
	Line       int     `json:"line"`
	EndLine    int     `json:"endLine"`
	Container  string  `json:"container,omitempty"`
	Signature  string  `json:"signature,omitempty"`
	Method     string  `json:"method"`
	Confidence float64 `json:"confidence"`
}

type Import struct {
	Specifier  string  `json:"specifier"`
	Kind       string  `json:"kind"`
	Line       int     `json:"line"`
	Method     string  `json:"method"`
	Confidence float64 `json:"confidence"`
}

type Analysis struct {
	FileID        string
	Path          string
	Language      string
	ContentHash   string
	ParserVersion string
	Symbols       []Symbol
	Imports       []Import
}

type SymbolHit struct {
	FileID   string `json:"fileId"`
	Path     string `json:"path"`
	Language string `json:"language"`
	Symbol   Symbol `json:"symbol"`
}

type StoredImport struct {
	FileID string
	Path   string
	Import
}

// GraphNode is one node of the dependency graph.
type GraphNode struct {
	ID       string `json:"id"`
	Path     string `json:"path,omitempty"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
	Language string `json:"language,omitempty"`
	External bool   `json:"external,omitempty"`
}

// GraphEdge is one dependency edge of the graph.
type GraphEdge struct {
	From       string  `json:"from"`
	To         string  `json:"to"`
	Kind       string  `json:"kind"`
	Resolved   bool    `json:"resolved"`
	External   bool    `json:"external"`
	Confidence float64 `json:"confidence"`
}

// DependencyGraph is a focused dependency subgraph.
type DependencyGraph struct {
	Focus     string      `json:"focus,omitempty"`
	Direction string      `json:"direction"`
	Depth     int         `json:"depth"`
	Nodes     []GraphNode `json:"nodes"`
	Edges     []GraphEdge `json:"edges"`
	Truncated bool        `json:"truncated"`
}
