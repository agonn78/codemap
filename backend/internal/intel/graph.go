package intel

import (
	"sort"
	"strings"
)

const (
	MaxGraphNodes = 2000
	MaxGraphEdges = 4000
)

// BuildGraph returns a bounded dependency subgraph around focus.
// direction is "out", "in" or "both"; depth is clamped to 1..4.
func BuildGraph(files []FileRef, entries []StoredImport, focus, direction string, depth int) DependencyGraph {
	if depth <= 0 {
		depth = 1
	}
	if depth > 4 {
		depth = 4
	}
	switch direction {
	case "out", "in", "both":
	default:
		direction = "both"
	}
	dependencies := ResolveImports(files, entries)
	language := make(map[string]string, len(files))
	name := make(map[string]string, len(files))
	for _, file := range files {
		language[file.Path] = file.Language
		name[file.Path] = pathBase(file.Path)
	}

	nodeKey := func(dep Dependency) string {
		if dep.TargetKind == "file" && dep.ToFileID != "" {
			return "file:" + dep.ToFileID
		}
		if dep.TargetKind == "package" && dep.ToPath != "" {
			return "pkg:" + dep.ToPath
		}
		return "ext:" + dep.Specifier
	}

	outgoing := make(map[string][]Dependency)
	incoming := make(map[string][]Dependency)
	nodes := make(map[string]GraphNode)
	edges := make(map[string]GraphEdge)

	addNode := func(id, pathValue, nodeName, kind, lang string, external bool) {
		if _, ok := nodes[id]; ok {
			return
		}
		nodes[id] = GraphNode{ID: id, Path: pathValue, Name: nodeName, Kind: kind, Language: lang, External: external}
	}
	for _, dep := range dependencies {
		from := "file:" + dep.FromFileID
		addNode(from, dep.FromPath, name[dep.FromPath], "file", language[dep.FromPath], false)
		to := nodeKey(dep)
		switch dep.TargetKind {
		case "file":
			addNode(to, dep.ToPath, name[dep.ToPath], "file", language[dep.ToPath], false)
		case "package":
			addNode(to, dep.ToPath, dep.ToPath, "package", "", false)
		default:
			addNode(to, "", dep.Specifier, "external", "", true)
		}
		edgeKey := from + "->" + to
		if _, ok := edges[edgeKey]; !ok {
			edges[edgeKey] = GraphEdge{From: from, To: to, Kind: dep.Kind, Resolved: dep.Resolved, External: dep.External, Confidence: dep.Confidence}
		}
		outgoing[from] = append(outgoing[from], dep)
		incoming[to] = append(incoming[to], dep)
	}

	start := ""
	if focus != "" {
		for _, file := range files {
			if file.ID == focus || file.Path == focus {
				start = "file:" + file.ID
				break
			}
		}
	}
	if start == "" && len(files) > 0 {
		start = "file:" + files[0].ID
	}

	selected := map[string]struct{}{}
	if start != "" {
		frontier := []string{start}
		selected[start] = struct{}{}
		for level := 0; level < depth && len(frontier) > 0; level++ {
			var next []string
			for _, current := range frontier {
				if direction != "in" {
					for _, dep := range outgoing[current] {
						key := nodeKey(dep)
						if _, ok := selected[key]; !ok {
							selected[key] = struct{}{}
							next = append(next, key)
						}
					}
				}
				if direction != "out" {
					for _, dep := range incoming[current] {
						key := "file:" + dep.FromFileID
						if _, ok := selected[key]; !ok {
							selected[key] = struct{}{}
							next = append(next, key)
						}
					}
				}
			}
			frontier = next
		}
	} else {
		for id := range nodes {
			selected[id] = struct{}{}
		}
	}

	result := DependencyGraph{Focus: start, Direction: direction, Depth: depth, Nodes: []GraphNode{}, Edges: []GraphEdge{}}
	keys := make([]string, 0, len(selected))
	for id := range selected {
		if _, ok := nodes[id]; ok {
			keys = append(keys, id)
		}
	}
	sort.Strings(keys)
	for _, id := range keys {
		if len(result.Nodes) >= MaxGraphNodes {
			result.Truncated = true
			break
		}
		result.Nodes = append(result.Nodes, nodes[id])
	}
	edgeKeys := make([]string, 0, len(edges))
	for key := range edges {
		edge := edges[key]
		if _, ok := selected[edge.From]; !ok {
			continue
		}
		if _, ok := selected[edge.To]; !ok {
			continue
		}
		edgeKeys = append(edgeKeys, key)
	}
	sort.Strings(edgeKeys)
	for _, key := range edgeKeys {
		if len(result.Edges) >= MaxGraphEdges {
			result.Truncated = true
			break
		}
		result.Edges = append(result.Edges, edges[key])
	}
	return result
}

func pathBase(value string) string {
	if index := strings.LastIndexByte(value, '/'); index >= 0 {
		return value[index+1:]
	}
	return value
}
