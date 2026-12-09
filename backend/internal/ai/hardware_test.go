package ai

import "testing"

func TestRecommendBackend(t *testing.T) {
	cases := []struct {
		name     string
		goos     string
		nvidia   bool
		vulkan   bool
		metal    bool
		expected string
	}{
		{"apple silicon metal", "darwin", false, false, true, BackendMetal},
		{"darwin without metal", "darwin", false, false, false, BackendCPU},
		{"darwin ignores vulkan", "darwin", false, true, false, BackendCPU},
		{"linux nvidia", "linux", true, false, false, BackendCUDA},
		{"linux nvidia wins over vulkan", "linux", true, true, false, BackendCUDA},
		{"linux vulkan", "linux", false, true, false, BackendVulkan},
		{"linux cpu", "linux", false, false, false, BackendCPU},
		{"windows nvidia", "windows", true, false, false, BackendCUDA},
		{"windows vulkan", "windows", false, true, false, BackendVulkan},
		{"windows cpu", "windows", false, false, false, BackendCPU},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			got := recommendBackend(testCase.goos, testCase.nvidia, testCase.vulkan, testCase.metal)
			if got != testCase.expected {
				t.Fatalf("recommendBackend(%q, %v, %v, %v) = %q, want %q",
					testCase.goos, testCase.nvidia, testCase.vulkan, testCase.metal, got, testCase.expected)
			}
		})
	}
}
