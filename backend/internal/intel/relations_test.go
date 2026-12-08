package intel

import "testing"

func relationFixture() ([]RelationFile, []RelationFolder, []StoredImport) {
	files := []RelationFile{
		{ID: "f_main", Path: "src/main.c", Name: "main.c", Language: "C", FolderID: "d_src", FolderPath: "src"},
		{ID: "f_example_h", Path: "src/example.h", Name: "example.h", Language: "C", FolderID: "d_src", FolderPath: "src"},
		{ID: "f_example_c", Path: "src/example.c", Name: "example.c", Language: "C", FolderID: "d_src", FolderPath: "src"},
		{ID: "f_util_h", Path: "include/util.h", Name: "util.h", Language: "C", FolderID: "d_include", FolderPath: "include"},
	}
	folders := []RelationFolder{
		{ID: "d_src", Path: "src", Name: "src", Depth: 1},
		{ID: "d_include", Path: "include", Name: "include", Depth: 1},
	}
	entries := []StoredImport{
		{FileID: "f_main", Path: "src/main.c", Import: Import{Specifier: "example.h", Kind: "include", Line: 1, Method: "lexical", Confidence: 0.82}},
		{FileID: "f_main", Path: "src/main.c", Import: Import{Specifier: "example.h", Kind: "include", Line: 2, Method: "lexical", Confidence: 0.82}},
		{FileID: "f_main", Path: "src/main.c", Import: Import{Specifier: "util.h", Kind: "include-system", Line: 3, Method: "lexical", Confidence: 0.82}},
		{FileID: "f_main", Path: "src/main.c", Import: Import{Specifier: "stdio.h", Kind: "include-system", Line: 4, Method: "lexical", Confidence: 0.82}},
	}
	return files, folders, entries
}

func TestResolveCIncludes(t *testing.T) {
	files, _, entries := relationFixture()
	dependencies := ResolveImports(
		[]FileRef{
			{ID: "f_main", Path: "src/main.c", Language: "C"},
			{ID: "f_example_h", Path: "src/example.h", Language: "C"},
			{ID: "f_util_h", Path: "include/util.h", Language: "C"},
		},
		entries,
	)
	if len(dependencies) != 4 {
		t.Fatalf("expected 4 dependencies, got %d", len(dependencies))
	}
	if dependencies[0].ToFileID != "f_example_h" || !dependencies[0].Resolved {
		t.Fatalf("quoted include should resolve next to the source: %+v", dependencies[0])
	}
	if dependencies[0].Reason != "relative" || dependencies[0].Resolution < 0.9 {
		t.Fatalf("quoted include should be certain: %+v", dependencies[0])
	}
	if dependencies[2].ToFileID != "f_util_h" || !dependencies[2].Resolved {
		t.Fatalf("angle include should resolve in include/: %+v", dependencies[2])
	}
	if !dependencies[3].External || dependencies[3].TargetKind != "external" {
		t.Fatalf("system header should stay external: %+v", dependencies[3])
	}
	_ = files
}

func TestBuildRelationsDeduplicatesAndPairsHeaders(t *testing.T) {
	files, folders, entries := relationFixture()
	index := BuildRelations(files, folders, entries)

	var includeEdge *RelationEdge
	var implementation *RelationEdge
	for i := range index.Edges {
		edge := &index.Edges[i]
		switch {
		case edge.From == "f_main" && edge.To == "f_example_h" && edge.Kind == "include":
			includeEdge = edge
		case edge.From == "f_example_c" && edge.To == "f_example_h" && edge.Kind == "implementation":
			implementation = edge
		}
	}
	if includeEdge == nil {
		t.Fatal("missing main.c -> example.h include edge")
	}
	if includeEdge.Count != 2 {
		t.Fatalf("duplicate includes should be counted once, count=%d", includeEdge.Count)
	}
	if includeEdge.Certainty != "certain" {
		t.Fatalf("resolved lexical include should be certain, got %s", includeEdge.Certainty)
	}
	if implementation == nil {
		t.Fatal("missing source/header implementation pairing")
	}
	if implementation.Certainty != "approximate" {
		t.Fatalf("header/source pairing must be approximate, got %s", implementation.Certainty)
	}
	if index.External != 1 {
		t.Fatalf("expected one external system header, got %d", index.External)
	}
}

func TestRelationsFolderAggregation(t *testing.T) {
	files, folders, entries := relationFixture()
	index := BuildRelations(files, folders, entries)
	graph := RelationsOverview(index, "folder", 100)
	if graph.Granularity != "folder" || graph.Scope != "overview" {
		t.Fatalf("unexpected graph header: %+v", graph)
	}
	var srcToInclude *RelationEdge
	for i := range graph.Edges {
		edge := &graph.Edges[i]
		if edge.From == "d_src" && edge.To == "d_include" {
			srcToInclude = edge
		}
	}
	if srcToInclude == nil {
		t.Fatalf("missing src -> include aggregate, edges=%+v", graph.Edges)
	}
	if srcToInclude.Count != 1 || srcToInclude.Kind != "include" {
		t.Fatalf("unexpected aggregate: %+v", srcToInclude)
	}
	if srcToInclude.Certainty != "certain" {
		t.Fatalf("include aggregate should stay certain, got %s", srcToInclude.Certainty)
	}
	if len(graph.Nodes) != 2 || graph.Files != 0 || graph.Folders != 2 {
		t.Fatalf("unexpected folder nodes: %+v", graph.Nodes)
	}
}

func TestRelationsNeighborhoodDirectionsAndDepth(t *testing.T) {
	files := []RelationFile{
		{ID: "f_a", Path: "a.c", Name: "a.c", Language: "C", FolderID: "d", FolderPath: "."},
		{ID: "f_b", Path: "b.h", Name: "b.h", Language: "C", FolderID: "d", FolderPath: "."},
		{ID: "f_c", Path: "c.h", Name: "c.h", Language: "C", FolderID: "d", FolderPath: "."},
	}
	entries := []StoredImport{
		{FileID: "f_a", Path: "a.c", Import: Import{Specifier: "b.h", Kind: "include", Line: 1, Confidence: 0.82}},
		{FileID: "f_b", Path: "b.h", Import: Import{Specifier: "c.h", Kind: "include", Line: 1, Confidence: 0.82}},
	}
	index := BuildRelations(files, nil, entries)
	out := RelationsNeighborhood(index, "f_a", "out", 2, 100)
	if len(out.Nodes) != 3 || len(out.Edges) != 2 {
		t.Fatalf("expected a -> b -> c, got nodes=%d edges=%d", len(out.Nodes), len(out.Edges))
	}
	if out.Nodes[0].ID != "f_a" || out.Nodes[0].Depth != 0 {
		t.Fatalf("focus must be first at depth 0: %+v", out.Nodes[0])
	}
	in := RelationsNeighborhood(index, "f_c", "in", 2, 100)
	if len(in.Nodes) != 3 || len(in.Edges) != 2 {
		t.Fatalf("expected reverse walk to a, got nodes=%d edges=%d", len(in.Nodes), len(in.Edges))
	}
	shallow := RelationsNeighborhood(index, "f_a", "out", 1, 100)
	if len(shallow.Nodes) != 2 || len(shallow.Edges) != 1 {
		t.Fatalf("depth 1 should stop at b.h, got nodes=%d edges=%d", len(shallow.Nodes), len(shallow.Edges))
	}
}
