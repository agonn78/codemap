//go:build darwin

package project

import "testing"

func TestNormalizeMacPickerPath(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
	}{
		{name: "trailing separator", raw: "/Users/ewan/Projets/demo/\n", want: "/Users/ewan/Projets/demo"},
		{name: "spaces preserved", raw: "/Users/ewan/Mon dossier /\n", want: "/Users/ewan/Mon dossier "},
		{name: "root", raw: "/\n", want: "/"},
		{name: "empty", raw: "\n", want: ""},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := normalizeMacPickerPath(test.raw); got != test.want {
				t.Fatalf("normalizeMacPickerPath(%q) = %q, want %q", test.raw, got, test.want)
			}
		})
	}
}

func TestFirstLine(t *testing.T) {
	if got := firstLine([]byte("execution error: User canceled. (-128)\n")); got != "execution error: User canceled. (-128)" {
		t.Fatalf("firstLine returned %q", got)
	}
	if got := firstLine(nil); got != "erreur inconnue" {
		t.Fatalf("firstLine(nil) = %q", got)
	}
}
