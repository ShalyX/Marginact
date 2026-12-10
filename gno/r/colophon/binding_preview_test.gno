package colophon

import (
	"strings"
	"testing"

	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon_target"
)

func TestPreviewChecksCanonicalBinding(t *testing.T) {
	spec := mustGetSpec(3)
	target := colophon_target.TargetPkgPath()
	draft := strings.Replace(spec.Content, "@param[SandboxFeeBps] = 250", "@param[SandboxFeeBps] = 150", 1)
	accepted := PreviewDiffJSON(spec.ID, draft, target, "SandboxFeeBps", "250", "150", 0)
	if !strings.Contains(accepted, `"paramBindingOk":true`) || !strings.Contains(accepted, `"canonicalBindingChecked":true`) {
		t.Fatalf("canonical binding should pass: %s", accepted)
	}
	prose := PreviewDiffJSON(spec.ID, draft, "", "", "", "", 0)
	if !strings.Contains(prose, `"paramBindingOk":false`) || !strings.Contains(prose, "unauthorized governed directive change") {
		t.Fatalf("prose-only preview should reject the directive change: %s", prose)
	}
	mismatch := PreviewDiffJSON(spec.ID, draft, target, "FeeBps", "250", "150", 0)
	if !strings.Contains(mismatch, `"paramBindingOk":false`) || !strings.Contains(mismatch, "wrong authoritative charter or spec") {
		t.Fatalf("preview should reject a binding outside the spec's authority: %s", mismatch)
	}
}
