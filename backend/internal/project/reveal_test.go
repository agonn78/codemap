package project

import (
	"path/filepath"
	"testing"
)

func TestRevealCommand(t *testing.T) {
	path := filepath.Join("tmp", "demo.txt")
	tests := []struct {
		goos string
		name string
		args []string
	}{
		{goos: "darwin", name: "open", args: []string{"-R", path}},
		{goos: "windows", name: "explorer.exe", args: []string{"/select,", path}},
		{goos: "linux", name: "xdg-open", args: []string{filepath.Dir(path)}},
	}
	for _, test := range tests {
		name, args := revealCommand(test.goos, path)
		if name != test.name {
			t.Fatalf("%s: command = %q, want %q", test.goos, name, test.name)
		}
		if len(args) != len(test.args) {
			t.Fatalf("%s: args = %v, want %v", test.goos, args, test.args)
		}
		for index := range args {
			if args[index] != test.args[index] {
				t.Fatalf("%s: args[%d] = %q, want %q", test.goos, index, args[index], test.args[index])
			}
		}
	}
}
