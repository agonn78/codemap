package intel

import (
	"math"
	"path"
	"sort"
	"strings"
	"time"
)

// Relation limits keep every response bounded. The frontend can ask for less
// but never for more; the cache still holds the full resolved index.
const (
	MaxRelationEdges = 2000
	MaxRelationNodes = 800
)

// RelationFile is one project file in the relations index. FolderID is the
// immediate parent folder, which is enough for module-level aggregation.
type RelationFile struct {
	ID         string
	Path       string
	Name       string
	Language   string
	FolderID   string
	FolderPath string
}

// RelationFolder is one folder that can receive aggregated edges.
type RelationFolder struct {
	ID    string
	Path  string
	Name  string
	Depth int
}

// RelationNode is a file or folder rendered by the Relations layer.
type RelationNode struct {
	ID       string `json:"id"`
	Path     string `json:"path,omitempty"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
	Language string `json:"language,omitempty"`
	FolderID string `json:"folderId,omitempty"`
	Depth    int    `json:"depth,omitempty"`
	Direct   bool   `json:"direct,omitempty"`
}

// RelationEdge is one oriented relation. From depends on To.
type RelationEdge struct {
	From                 string         `json:"from"`
	To                   string         `json:"to"`
	Kind                 string         `json:"kind"`
	Certainty            string         `json:"certainty"`
	Count                int            `json:"count"`
	Resolved             bool           `json:"resolved"`
	External             bool           `json:"external"`
	Confidence           float64        `json:"confidence"`
	ResolutionConfidence float64        `json:"resolutionConfidence"`
	Reason               string         `json:"reason,omitempty"`
	Line                 int            `json:"line,omitempty"`
	FromPath             string         `json:"fromPath,omitempty"`
	ToPath               string         `json:"toPath,omitempty"`
	Kinds                map[string]int `json:"kinds,omitempty"`
}

// RelationsGraph is the bounded payload returned by the overview and
// neighborhood endpoints.
type RelationsGraph struct {
	Scope       string         `json:"scope"`
	Granularity string         `json:"granularity"`
	Focus       string         `json:"focus,omitempty"`
	Direction   string         `json:"direction,omitempty"`
	Depth       int            `json:"depth,omitempty"`
	Nodes       []RelationNode `json:"nodes"`
	Edges       []RelationEdge `json:"edges"`
	TotalEdges  int            `json:"totalEdges"`
	HiddenEdges int            `json:"hiddenEdges"`
	Files       int            `json:"files"`
	Folders     int            `json:"folders"`
	External    int            `json:"external"`
	Unresolved  int            `json:"unresolved"`
	Kinds       map[string]int `json:"kinds"`
	Truncated   bool           `json:"truncated"`
	GeneratedAt string         `json:"generatedAt"`
}

// RelationsIndex is the cached, file-level view of the project relations.
type RelationsIndex struct {
	Files      []RelationFile
	Folders    []RelationFolder
	Edges      []RelationEdge
	External   int
	Unresolved int
	Kinds      map[string]int
}

var sourceExtensions = map[string]struct{}{
	".c": {}, ".cc": {}, ".cpp": {}, ".cxx": {}, ".m": {}, ".mm": {},
}

var headerExtensions = []string{".h", ".hpp", ".hh", ".hxx"}

// BuildRelations resolves imports once and derives the deterministic relation
// edge set, including the approximate source/header implementation pairing.
func BuildRelations(files []RelationFile, folders []RelationFolder, entries []StoredImport) *RelationsIndex {
	refs := make([]FileRef, 0, len(files))
	byID := make(map[string]RelationFile, len(files))
	byPath := make(map[string]RelationFile, len(files))
	headersByBase := make(map[string][]RelationFile)
	for _, file := range files {
		refs = append(refs, FileRef{ID: file.ID, Path: file.Path, Language: file.Language})
		byID[file.ID] = file
		byPath[file.Path] = file
		if isHeader(file.Path) {
			headersByBase[path.Base(file.Path)] = append(headersByBase[path.Base(file.Path)], file)
		}
	}

	index := &RelationsIndex{
		Files:   files,
		Folders: folders,
		Kinds:   make(map[string]int),
	}
	edges := make(map[string]*RelationEdge)
	add := func(edge RelationEdge) {
		key := edge.From + "|" + edge.To + "|" + edge.Kind
		if current, ok := edges[key]; ok {
			current.Count += edge.Count
			if edge.Confidence > current.Confidence {
				current.Confidence = edge.Confidence
			}
			if edge.ResolutionConfidence > current.ResolutionConfidence {
				current.ResolutionConfidence = edge.ResolutionConfidence
			}
			if current.Line == 0 || (edge.Line > 0 && edge.Line < current.Line) {
				current.Line = edge.Line
			}
			current.Certainty = weakerCertainty(current.Certainty, edge.Certainty)
			return
		}
		copied := edge
		edges[key] = &copied
	}

	for _, dependency := range ResolveImports(refs, entries) {
		switch {
		case dependency.Resolved && dependency.TargetKind == "file" && dependency.ToFileID != "":
			if dependency.FromFileID == dependency.ToFileID {
				continue
			}
			kind := normalizeRelationKind(dependency.Kind)
			certainty := relationCertainty(dependency.Confidence, dependency.Resolution)
			add(RelationEdge{
				From:                 dependency.FromFileID,
				To:                   dependency.ToFileID,
				Kind:                 kind,
				Certainty:            certainty,
				Count:                1,
				Resolved:             true,
				Confidence:           dependency.Confidence,
				ResolutionConfidence: dependency.Resolution,
				Reason:               dependency.Reason,
				Line:                 dependency.Line,
				FromPath:             dependency.FromPath,
				ToPath:               dependency.ToPath,
			})
			index.Kinds[kind]++
		case dependency.External:
			index.External++
		default:
			index.Unresolved++
		}
	}

	// A source file and its matching header are a real architectural pair
	// even when the source does not include the header explicitly. This is a
	// heuristic: it is always reported as approximate.
	for _, file := range files {
		if _, ok := sourceExtensions[strings.ToLower(path.Ext(file.Path))]; !ok {
			continue
		}
		if header, ok := matchHeader(file, byPath, headersByBase); ok {
			add(RelationEdge{
				From:                 file.ID,
				To:                   header.ID,
				Kind:                 "implementation",
				Certainty:            "approximate",
				Count:                1,
				Resolved:             true,
				Confidence:           0.55,
				ResolutionConfidence: 0.55,
				Reason:               "header-source",
				FromPath:             file.Path,
				ToPath:               header.Path,
			})
			index.Kinds["implementation"]++
		}
	}

	index.Edges = make([]RelationEdge, 0, len(edges))
	for _, edge := range edges {
		index.Edges = append(index.Edges, *edge)
	}
	sort.Slice(index.Edges, func(i, j int) bool {
		a, b := index.Edges[i], index.Edges[j]
		if a.From != b.From {
			return a.From < b.From
		}
		if a.To != b.To {
			return a.To < b.To
		}
		return a.Kind < b.Kind
	})
	return index
}

// RelationsOverview returns the whole project at file or folder granularity.
func RelationsOverview(index *RelationsIndex, granularity string, maxEdges int) RelationsGraph {
	if granularity != "file" {
		granularity = "folder"
	}
	if maxEdges <= 0 || maxEdges > MaxRelationEdges {
		maxEdges = 800
	}
	graph := RelationsGraph{
		Scope: "overview", Granularity: granularity,
		Nodes: []RelationNode{}, Edges: []RelationEdge{},
		External: index.External, Unresolved: index.Unresolved,
		Kinds: make(map[string]int),
	}
	var source []RelationEdge
	if granularity == "folder" {
		source = aggregateFolders(index)
	} else {
		source = append([]RelationEdge(nil), index.Edges...)
	}
	graph.TotalEdges = len(source)
	sortRelationEdges(source)
	if len(source) > maxEdges {
		graph.HiddenEdges = len(source) - maxEdges
		graph.Truncated = true
		source = source[:maxEdges]
	}
	graph.Edges = append(graph.Edges, source...)
	for _, edge := range source {
		graph.Kinds[edge.Kind] += edge.Count
	}
	graph.Nodes = nodesForEdges(index, graph.Edges, granularity)
	for _, node := range graph.Nodes {
		if node.Kind == "folder" {
			graph.Folders++
		} else {
			graph.Files++
		}
	}
	graph.GeneratedAt = time.Now().UTC().Format(time.RFC3339)
	return graph
}

// RelationsNeighborhood walks the file graph around focus. Direct edges touch
// the focus; indirect edges are those reached through another file.
func RelationsNeighborhood(index *RelationsIndex, focus, direction string, depth, maxEdges int) RelationsGraph {
	if direction != "out" && direction != "in" {
		direction = "both"
	}
	if depth <= 0 {
		depth = 2
	}
	if depth > 4 {
		depth = 4
	}
	if maxEdges <= 0 || maxEdges > MaxRelationEdges {
		maxEdges = 1200
	}
	files := make(map[string]RelationFile, len(index.Files))
	for _, file := range index.Files {
		files[file.ID] = file
	}
	graph := RelationsGraph{
		Scope: "neighborhood", Granularity: "file", Focus: focus,
		Direction: direction, Depth: depth,
		Nodes: []RelationNode{}, Edges: []RelationEdge{},
		External: index.External, Unresolved: index.Unresolved,
		Kinds: make(map[string]int),
	}
	if _, ok := files[focus]; !ok {
		graph.GeneratedAt = time.Now().UTC().Format(time.RFC3339)
		return graph
	}

	outgoing := make(map[string][]RelationEdge)
	incoming := make(map[string][]RelationEdge)
	for _, edge := range index.Edges {
		outgoing[edge.From] = append(outgoing[edge.From], edge)
		incoming[edge.To] = append(incoming[edge.To], edge)
	}

	type queued struct {
		id   string
		dist int
	}
	visited := map[string]int{focus: 0}
	queue := []queued{{id: focus, dist: 0}}
	traversed := make(map[string]RelationEdge)
	truncated := false
	for len(queue) > 0 {
		current := queue[0]
		queue = queue[1:]
		if current.dist >= depth {
			continue
		}
		if direction != "in" {
			for _, edge := range outgoing[current.id] {
				traversed[edge.From+"|"+edge.To+"|"+edge.Kind] = edge
				if _, ok := visited[edge.To]; !ok {
					if len(visited) >= MaxRelationNodes {
						truncated = true
						continue
					}
					visited[edge.To] = current.dist + 1
					queue = append(queue, queued{id: edge.To, dist: current.dist + 1})
				}
			}
		}
		if direction != "out" {
			for _, edge := range incoming[current.id] {
				traversed[edge.From+"|"+edge.To+"|"+edge.Kind] = edge
				if _, ok := visited[edge.From]; !ok {
					if len(visited) >= MaxRelationNodes {
						truncated = true
						continue
					}
					visited[edge.From] = current.dist + 1
					queue = append(queue, queued{id: edge.From, dist: current.dist + 1})
				}
			}
		}
	}

	edges := make([]RelationEdge, 0, len(traversed))
	for _, edge := range traversed {
		if _, ok := visited[edge.From]; !ok {
			continue
		}
		if _, ok := visited[edge.To]; !ok {
			continue
		}
		edges = append(edges, edge)
	}
	graph.TotalEdges = len(edges)
	sort.Slice(edges, func(i, j int) bool {
		aDist := minInt(visited[edges[i].From], visited[edges[i].To])
		bDist := minInt(visited[edges[j].From], visited[edges[j].To])
		if aDist != bDist {
			return aDist < bDist
		}
		if edges[i].Count != edges[j].Count {
			return edges[i].Count > edges[j].Count
		}
		if edges[i].From != edges[j].From {
			return edges[i].From < edges[j].From
		}
		return edges[i].To < edges[j].To
	})
	if len(edges) > maxEdges {
		graph.HiddenEdges = len(edges) - maxEdges
		graph.Truncated = true
		edges = edges[:maxEdges]
	}
	graph.Truncated = graph.Truncated || truncated
	graph.Edges = append(graph.Edges, edges...)
	for _, edge := range edges {
		graph.Kinds[edge.Kind] += edge.Count
	}

	ids := make([]string, 0, len(visited))
	for id := range visited {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool {
		if visited[ids[i]] != visited[ids[j]] {
			return visited[ids[i]] < visited[ids[j]]
		}
		return ids[i] < ids[j]
	})
	for _, id := range ids {
		file, ok := files[id]
		if !ok {
			continue
		}
		graph.Nodes = append(graph.Nodes, RelationNode{
			ID: file.ID, Path: file.Path, Name: file.Name, Kind: "file",
			Language: file.Language, FolderID: file.FolderID,
			Depth: visited[id], Direct: visited[id] == 1,
		})
		graph.Files++
	}
	graph.GeneratedAt = time.Now().UTC().Format(time.RFC3339)
	return graph
}

func aggregateFolders(index *RelationsIndex) []RelationEdge {
	files := make(map[string]RelationFile, len(index.Files))
	for _, file := range index.Files {
		files[file.ID] = file
	}
	type bucket struct {
		edge       RelationEdge
		kinds      map[string]int
		certainty  map[string]int
		resolution float64
	}
	buckets := make(map[string]*bucket)
	for _, edge := range index.Edges {
		from := files[edge.From]
		to := files[edge.To]
		if from.FolderID == "" || to.FolderID == "" || from.FolderID == to.FolderID {
			continue
		}
		key := from.FolderID + "|" + to.FolderID
		current, ok := buckets[key]
		if !ok {
			current = &bucket{
				edge: RelationEdge{
					From: from.FolderID, To: to.FolderID,
					Kind: edge.Kind, Certainty: edge.Certainty,
					Resolved: true, Confidence: edge.Confidence,
				},
				kinds:     make(map[string]int),
				certainty: make(map[string]int),
			}
			buckets[key] = current
		}
		current.edge.Count += edge.Count
		current.kinds[edge.Kind] += edge.Count
		current.certainty[edge.Certainty] += edge.Count
		if edge.Confidence > current.edge.Confidence {
			current.edge.Confidence = edge.Confidence
		}
		current.resolution += edge.ResolutionConfidence * float64(edge.Count)
	}
	result := make([]RelationEdge, 0, len(buckets))
	for _, current := range buckets {
		current.edge.Kind = dominantKind(current.kinds)
		current.edge.Certainty = dominantCertainty(current.certainty)
		if current.edge.Count > 0 {
			current.edge.ResolutionConfidence = current.resolution / float64(current.edge.Count)
		}
		current.edge.Kinds = current.kinds
		result = append(result, current.edge)
	}
	return result
}

func nodesForEdges(index *RelationsIndex, edges []RelationEdge, granularity string) []RelationNode {
	nodes := make(map[string]RelationNode)
	if granularity == "folder" {
		for _, folder := range index.Folders {
			nodes[folder.ID] = RelationNode{
				ID: folder.ID, Path: folder.Path, Name: folder.Name,
				Kind: "folder", Depth: folder.Depth,
			}
		}
	} else {
		for _, file := range index.Files {
			nodes[file.ID] = RelationNode{
				ID: file.ID, Path: file.Path, Name: file.Name,
				Kind: "file", Language: file.Language, FolderID: file.FolderID,
			}
		}
	}
	seen := make(map[string]struct{})
	result := make([]RelationNode, 0, len(edges)*2)
	for _, edge := range edges {
		for _, id := range []string{edge.From, edge.To} {
			if _, ok := seen[id]; ok {
				continue
			}
			node, ok := nodes[id]
			if !ok {
				continue
			}
			seen[id] = struct{}{}
			result = append(result, node)
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].ID < result[j].ID })
	return result
}

func sortRelationEdges(edges []RelationEdge) {
	sort.Slice(edges, func(i, j int) bool {
		if edges[i].Count != edges[j].Count {
			return edges[i].Count > edges[j].Count
		}
		if edges[i].From != edges[j].From {
			return edges[i].From < edges[j].From
		}
		if edges[i].To != edges[j].To {
			return edges[i].To < edges[j].To
		}
		return edges[i].Kind < edges[j].Kind
	})
}

func matchHeader(file RelationFile, byPath map[string]RelationFile, headersByBase map[string][]RelationFile) (RelationFile, bool) {
	base := strings.TrimSuffix(file.Path, path.Ext(file.Path))
	for _, extension := range headerExtensions {
		if header, ok := byPath[base+extension]; ok {
			return header, true
		}
	}
	baseName := path.Base(base)
	for _, extension := range headerExtensions {
		matches := headersByBase[baseName+extension]
		if len(matches) == 0 {
			continue
		}
		best := matches[0]
		bestScore := -1
		for _, header := range matches {
			score := 0
			if path.Dir(header.Path) == path.Dir(file.Path) {
				score += 4
			}
			if strings.HasPrefix(header.Path, "include/") || strings.HasPrefix(header.Path, "inc/") {
				score += 2
			}
			if score > bestScore || (score == bestScore && len(header.Path) < len(best.Path)) {
				best = header
				bestScore = score
			}
		}
		return best, true
	}
	return RelationFile{}, false
}

func isHeader(value string) bool {
	extension := strings.ToLower(path.Ext(value))
	for _, candidate := range headerExtensions {
		if extension == candidate {
			return true
		}
	}
	return false
}

func normalizeRelationKind(kind string) string {
	switch kind {
	case "include", "include-system":
		return "include"
	case "import", "require", "from":
		return "import"
	case "use", "using":
		return "using"
	case "namespace":
		return "namespace"
	case "module":
		return "module"
	default:
		return "dependency"
	}
}

func relationCertainty(confidence, resolution float64) string {
	score := math.Min(confidence, resolution)
	switch {
	case score >= 0.8:
		return "certain"
	case score >= 0.55:
		return "probable"
	default:
		return "approximate"
	}
}

func weakerCertainty(a, b string) string {
	if certaintyRank(a) <= certaintyRank(b) {
		return a
	}
	return b
}

func certaintyRank(value string) int {
	switch value {
	case "certain":
		return 3
	case "probable":
		return 2
	default:
		return 1
	}
}

func dominantKind(kinds map[string]int) string {
	best := "dependency"
	bestCount := -1
	for kind, count := range kinds {
		if count > bestCount || (count == bestCount && kind < best) {
			best = kind
			bestCount = count
		}
	}
	return best
}

func dominantCertainty(values map[string]int) string {
	rank := map[string]int{"certain": 3, "probable": 2, "approximate": 1}
	best := "approximate"
	bestCount := -1
	for certainty, count := range values {
		if count > bestCount || (count == bestCount && rank[certainty] < rank[best]) {
			best = certainty
			bestCount = count
		}
	}
	return best
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
