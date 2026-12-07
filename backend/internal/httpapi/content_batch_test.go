package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestV1BatchContent(t *testing.T) {
	ts, manager, root := newProjectAPI(t)
	writeProjectFile(t, root, "src/long.txt", "one\ntwo\nthree\nfour\nfive\n")
	writeProjectFile(t, root, "src/tiny.go", "package demo\n")
	writeProjectFile(t, root, "assets/logo.png", "binary-ish")
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatalf("open: %d", status)
	}
	var tree struct {
		Nodes []struct {
			ID   string `json:"id"`
			Path string `json:"path"`
			Type string `json:"type"`
		} `json:"nodes"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/tree?limit=2000", &tree); code != http.StatusOK {
		t.Fatalf("tree: %d", code)
	}
	ids := map[string]string{}
	for _, node := range tree.Nodes {
		if node.Type == "file" {
			ids[node.Path] = node.ID
		}
	}
	body := `{"ids":["` + ids["src/long.txt"] + `","` + ids["src/tiny.go"] + `","` + ids["assets/logo.png"] + `","f_missing"],"maxLines":3}`
	var response struct {
		Items []struct {
			ID        string `json:"id"`
			Path      string `json:"path"`
			Content   string `json:"content"`
			Encoding  string `json:"encoding"`
			Binary    bool   `json:"binary"`
			Truncated bool   `json:"truncated"`
			Size      int64  `json:"size"`
			Lines     int    `json:"lines"`
			Error     string `json:"error"`
		} `json:"items"`
	}
	if code := postJSON(t, ts.URL+"/api/v1/files/content", body, &response); code != http.StatusOK {
		t.Fatalf("batch: %d", code)
	}
	if len(response.Items) != 4 {
		t.Fatalf("items: %+v", response.Items)
	}
	long := response.Items[0]
	if strings.Count(long.Content, "\n") != 2 || long.Lines != 3 || !long.Truncated {
		t.Fatalf("line cap: %+v", long)
	}
	if !strings.HasPrefix(long.Content, "one\ntwo\nthree") {
		t.Fatalf("content: %q", long.Content)
	}
	if strings.TrimRight(response.Items[1].Content, "\n") != "package demo" {
		t.Fatalf("tiny: %+v", response.Items[1])
	}
	if response.Items[2].Size == 0 {
		t.Fatalf("binary size missing: %+v", response.Items[2])
	}
	if !response.Items[2].Binary || response.Items[2].Encoding != "binary" {
		t.Fatalf("binary: %+v", response.Items[2])
	}
	if response.Items[3].Error != "not_found" {
		t.Fatalf("missing: %+v", response.Items[3])
	}

	if code := postJSON(t, ts.URL+"/api/v1/files/content", `{"ids":[],"maxLines":3}`, nil); code != http.StatusBadRequest {
		t.Fatalf("empty ids: %d", code)
	}
	if code := postJSON(t, ts.URL+"/api/v1/files/content", `{"ids":["a"],"maxLines":9999}`, nil); code != http.StatusBadRequest {
		t.Fatalf("maxLines: %d", code)
	}
	tooMany := make([]string, 41)
	for index := range tooMany {
		tooMany[index] = "f_x"
	}
	raw, _ := json.Marshal(map[string]any{"ids": tooMany})
	if code := postJSON(t, ts.URL+"/api/v1/files/content", string(raw), nil); code != http.StatusBadRequest {
		t.Fatalf("too many ids: %d", code)
	}
}
