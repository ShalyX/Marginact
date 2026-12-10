package diff

import (
	"strconv"
	"strings"
	"testing"
)

func TestRoundTripMatrix(t *testing.T) {
	cases := []struct {
		name string
		old  string
		new  string
		maxD int
	}{
		{"both_empty", "", "", 0},
		{"empty_to_single", "", "hello", 1},
		{"single_to_empty", "hello", "", 1},
		{"empty_to_multi", "", "line1\nline2\nline3", 3},
		{"multi_to_empty", "line1\nline2\nline3", "", 3},
		{"identical_single", "same", "same", 0},
		{"identical_multi", "a\nb\nc\nd", "a\nb\nc\nd", 0},
		{"trailing_newline_added", "a\nb", "a\nb\n", 1},
		{"trailing_newline_removed", "a\nb\n", "a\nb", 1},
		{"only_newlines", "\n", "\n\n", 1},
		{"single_line_replace", "old", "new", 2},
		{"middle_insert", "a\nb\nd\ne", "a\nb\nc\nd\ne", 1},
		{"middle_delete", "a\nb\nc\nd\ne", "a\nb\nd\ne", 1},
		{"head_insert", "b\nc", "a\nb\nc", 1},
		{"head_delete", "a\nb\nc", "b\nc", 1},
		{"tail_insert", "a\nb", "a\nb\nc", 1},
		{"tail_delete", "a\nb\nc", "a\nb", 1},
		{"disjoint_multi_hunk", "1\n2\n3\n4\n5\n6\n7\n8\n9", "1\nTWO\n3\n4\n5\n6\n7\nEIGHT\n9", 4},
		{"adjacent_edits", "1\n2\n3\n4\n5", "1\nTWO\n3\nFOUR\n5", 4},
		{"repeated_lines", "x\nx\nx\nx\nx", "x\nx\ny\nx\nx", 2},
		{"utf8_multibyte", "# RFC-001\n日本語テスト\n@param[FeeBps] = 250\nλ-calculus", "# RFC-001\n日本語アップデート\n@param[FeeBps] = 150\nλ-calculus", 4},
		{"full_rewrite", "a\nb\nc", "x\ny\nz\nw", 7},
		{"swap_blocks", "a\nb\nc\nd", "c\nd\na\nb", 4},
	}

	for _, tc := range cases {
		patch, err := CreatePatch(tc.old, tc.new)
		if err != nil {
			t.Fatalf("%s: CreatePatch unexpected error: %v", tc.name, err)
		}
		if patch.EditDistance > tc.maxD {
			t.Fatalf("%s: expected EditDistance <= %d, got %d", tc.name, tc.maxD, patch.EditDistance)
		}
		got, err := ApplyPatch(tc.old, patch)
		if err != nil {
			t.Fatalf("%s: ApplyPatch unexpected error: %v", tc.name, err)
		}
		if got != tc.new {
			t.Fatalf("%s: round-trip mismatch:\nwant=%q\ngot =%q", tc.name, tc.new, got)
		}
	}
}

func TestBoundsEnforcement(t *testing.T) {
	// Exceeding MaxSpecLines (401 lines) must fail cleanly.
	var b strings.Builder
	for i := 0; i <= MaxSpecLines; i++ {
		if i > 0 {
			b.WriteByte('\n')
		}
		b.WriteString("line ")
		b.WriteString(strconv.Itoa(i))
	}
	if _, err := CreatePatch(b.String(), "short"); err != ErrTooManyLines {
		t.Fatalf("expected ErrTooManyLines, got %v", err)
	}

	// Exceeding MaxD (128): 100 completely distinct lines -> 100 distinct lines (D=200 > 128).
	var a1, a2 strings.Builder
	for i := 0; i < 100; i++ {
		if i > 0 {
			a1.WriteByte('\n')
			a2.WriteByte('\n')
		}
		a1.WriteString("old-")
		a1.WriteString(strconv.Itoa(i))
		a2.WriteString("new-")
		a2.WriteString(strconv.Itoa(i))
	}
	if _, err := CreatePatch(a1.String(), a2.String()); err != ErrEditDistanceExceeded {
		t.Fatalf("expected ErrEditDistanceExceeded, got %v", err)
	}

	// Exactly MaxSpecLines (400) with small edit distance succeeds cleanly.
	var c1, c2 strings.Builder
	for i := 0; i < MaxSpecLines; i++ {
		if i > 0 {
			c1.WriteByte('\n')
			c2.WriteByte('\n')
		}
		if i == 200 {
			c1.WriteString("@param[FeeBps] = 250")
			c2.WriteString("@param[FeeBps] = 150")
		} else {
			line := "clause-" + strconv.Itoa(i)
			c1.WriteString(line)
			c2.WriteString(line)
		}
	}
	p, err := CreatePatch(c1.String(), c2.String())
	if err != nil {
		t.Fatalf("400-line small diff failed: %v", err)
	}
	if p.EditDistance != 2 {
		t.Fatalf("expected EditDistance=2, got %d", p.EditDistance)
	}
	got, err := ApplyPatch(c1.String(), p)
	if err != nil || got != c2.String() {
		t.Fatalf("400-line round-trip failed: err=%v", err)
	}
}

func TestApplyPatchAnchored_DisjointFastForward(t *testing.T) {
	v1 := strings.Join([]string{
		"# RFC-002: Fee Schedule",
		"",
		"## Section 1: Overview",
		"Protocol fees fund validator operations.",
		"Fees are denominated in ugnot.",
		"",
		"## Section 2: Parameters",
		"Canonical fee rate directive:",
		"@param[FeeBps] = 250",
		"Applied atomically across realms.",
		"",
		"## Section 3: Notes",
		"Initial draft note.",
		"Reviewed by protocol contributors.",
	}, "\n")

	// PR-A adds two new prose lines near the top (Section 1), shifting later lines by +2.
	v2 := strings.Join([]string{
		"# RFC-002: Fee Schedule",
		"",
		"## Section 1: Overview",
		"Protocol fees fund validator operations.",
		"Added clarify clause 1.",
		"Added clarify clause 2.",
		"Fees are denominated in ugnot.",
		"",
		"## Section 2: Parameters",
		"Canonical fee rate directive:",
		"@param[FeeBps] = 250",
		"Applied atomically across realms.",
		"",
		"## Section 3: Notes",
		"Initial draft note.",
		"Reviewed by protocol contributors.",
	}, "\n")

	// PR-B (authored against v1!) modifies @param[FeeBps] = 250 -> 150 in Section 2.
	v1WithPRB := strings.Replace(v1, "@param[FeeBps] = 250", "@param[FeeBps] = 150", 1)
	patchB, err := CreatePatch(v1, v1WithPRB)
	if err != nil {
		t.Fatalf("CreatePatch B failed: %v", err)
	}

	// Exact ApplyPatch on v2 must fail because BaseLineCount changed.
	if _, err := ApplyPatch(v2, patchB); err != ErrPatchMismatch {
		t.Fatalf("expected ErrPatchMismatch on exact apply against v2, got %v", err)
	}

	// Anchored ApplyPatchAnchored on v2 MUST fast-forward cleanly with shifted=true!
	v3, shifted, err := ApplyPatchAnchored(v2, patchB)
	if err != nil {
		t.Fatalf("ApplyPatchAnchored disjoint fast-forward failed: %v", err)
	}
	if !shifted {
		t.Fatalf("expected shifted=true after +2 line offset shift")
	}
	wantV3 := strings.Replace(v2, "@param[FeeBps] = 250", "@param[FeeBps] = 150", 1)
	if v3 != wantV3 {
		t.Fatalf("fast-forward output mismatch:\nwant=%q\ngot =%q", wantV3, v3)
	}
}

func TestApplyPatchAnchored_RejectsOverlapAndAmbiguity(t *testing.T) {
	v1 := strings.Join([]string{
		"line 1",
		"line 2",
		"context before 1",
		"context before 2",
		"@param[FeeBps] = 250",
		"context after 1",
		"context after 2",
		"line 8",
	}, "\n")

	// PR-A modifies @param[FeeBps] = 250 -> 200.
	v2 := strings.Replace(v1, "@param[FeeBps] = 250", "@param[FeeBps] = 200", 1)
	// PR-B (based on v1) modifies @param[FeeBps] = 250 -> 150.
	v1B := strings.Replace(v1, "@param[FeeBps] = 250", "@param[FeeBps] = 150", 1)
	patchB, err := CreatePatch(v1, v1B)
	if err != nil {
		t.Fatalf("CreatePatch failed: %v", err)
	}
	if _, _, err := ApplyPatchAnchored(v2, patchB); err != ErrPatchConflict {
		t.Fatalf("expected ErrPatchConflict on overlapping param edit, got %v", err)
	}

	// PR-C modifies one of the 2-line context anchors immediately above the param.
	v2Ctx := strings.Replace(v1, "context before 2", "MODIFIED CONTEXT", 1)
	if _, _, err := ApplyPatchAnchored(v2Ctx, patchB); err != ErrPatchConflict {
		t.Fatalf("expected ErrPatchConflict when context line changed, got %v", err)
	}

	// Ambiguous match: duplicate the exact block in v2 so context appears twice.
	v2Dup := v1 + "\n---\n" + v1
	if _, _, err := ApplyPatchAnchored(v2Dup, patchB); err != ErrPatchConflict {
		t.Fatalf("expected ErrPatchConflict on ambiguous duplicate context, got %v", err)
	}
}

func TestVerifyParamBinding_LiarPatchDefense(t *testing.T) {
	base := "# Spec\n@param[FeeBps] = 250\nFooter"
	honest := "# Spec\n@param[FeeBps] = 150\nFooter"
	liarProseOnly := "# Spec (updated fee to 150)\n@param[FeeBps] = 250\nFooter"
	liarDoubleInsert := "# Spec\n@param[FeeBps] = 150\n@param[FeeBps] = 9500\nFooter"

	pHonest, err := CreatePatch(base, honest)
	if err != nil {
		t.Fatalf("honest patch failed: %v", err)
	}
	if err := VerifyParamBinding(pHonest, "FeeBps", "250", "150"); err != nil {
		t.Fatalf("honest binding rejected: %v", err)
	}
	// Mismatched proposed value in ActionSpec (the classic Liar Patch attack).
	if err := VerifyParamBinding(pHonest, "FeeBps", "250", "9500"); err != ErrParamBindingMismatch {
		t.Fatalf("expected ErrParamBindingMismatch for mismatched newVal, got %v", err)
	}
	// Mismatched old value.
	if err := VerifyParamBinding(pHonest, "FeeBps", "300", "150"); err != ErrParamBindingMismatch {
		t.Fatalf("expected ErrParamBindingMismatch for mismatched oldVal, got %v", err)
	}

	pProse, err := CreatePatch(base, liarProseOnly)
	if err != nil {
		t.Fatalf("prose patch failed: %v", err)
	}
	if err := VerifyParamBinding(pProse, "FeeBps", "250", "150"); err != ErrParamBindingMismatch {
		t.Fatalf("expected ErrParamBindingMismatch for prose-only patch, got %v", err)
	}

	pDouble, err := CreatePatch(base, liarDoubleInsert)
	if err != nil {
		t.Fatalf("double insert patch failed: %v", err)
	}
	if err := VerifyParamBinding(pDouble, "FeeBps", "250", "150"); err != ErrParamBindingMismatch {
		t.Fatalf("expected ErrParamBindingMismatch for double param insert, got %v", err)
	}

	val, count, ok := FindParamValue(base, "FeeBps")
	if !ok || count != 1 || val != "250" {
		t.Fatalf("FindParamValue unexpected: val=%q count=%d ok=%v", val, count, ok)
	}
}

func TestFormatUnifiedDiffAndLineageSVG(t *testing.T) {
	p, err := CreatePatch("line1\n@param[FeeBps] = 250\nline3", "line1\n@param[FeeBps] = 150\nline3")
	if err != nil {
		t.Fatalf("CreatePatch failed: %v", err)
	}
	u := FormatUnifiedDiff(p, "RFC-002@v1", "RFC-002@v2")
	if !strings.Contains(u, "--- RFC-002@v1") || !strings.Contains(u, "-@param[FeeBps] = 250") || !strings.Contains(u, "+@param[FeeBps] = 150") {
		t.Fatalf("unexpected unified diff output:\n%s", u)
	}

	svg := RenderLineageSVG("RFC-002 Provenance & Target Binding", []LineageNode{
		{ID: "rfc1", Label: "RFC-001", Subtitle: "Charter Base (v1)", Column: 0},
		{ID: "rfc2", Label: "RFC-002", Subtitle: "Fee Schedule (v2)", Column: 1, Highlight: true},
		{ID: "target", Label: "colophon_target", Subtitle: "FeeBps = 150", Column: 2},
	}, []LineageEdge{
		{FromID: "rfc1", ToID: "rfc2", Label: "500 bps"},
		{FromID: "rfc2", ToID: "target", Label: "cross(cur)"},
	})
	if !strings.HasPrefix(svg, "<svg ") || !strings.HasSuffix(svg, "</svg>") {
		t.Fatalf("invalid SVG envelope")
	}
	if !strings.Contains(svg, "RFC-002") || !strings.Contains(svg, "cross(cur)") {
		t.Fatalf("missing expected SVG labels")
	}
}
