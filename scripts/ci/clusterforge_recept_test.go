package recipes

// Controleert deploy/clusterforge/cssthema.cfr met de parser van ClusterForge zelf.
// De CI-job "ClusterForge" kopieert dit bestand naar internal/recipes van een checkout van
// github.com/Jonasz1996/ClusterForge en draait het daar (zie .github/workflows/ci.yml).

import (
	"os"
	"testing"
)

func TestCssthemaRecept(t *testing.T) {
	src, err := os.ReadFile(os.Getenv("CSSTHEMA_RECEPT"))
	if err != nil {
		t.Fatal(err)
	}
	r, diags := Parse(string(src))
	for _, d := range diags {
		t.Errorf("cssthema.cfr: %v", d)
	}
	if r == nil {
		t.Fatal("cssthema.cfr: recept niet geldig")
	}
	if r.Name != "cssthema" {
		t.Fatalf("naam %q", r.Name)
	}
}
