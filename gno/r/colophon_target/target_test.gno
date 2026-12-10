package colophon_target

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
)

func assertPanicsContains(t *testing.T, substr string, fn func()) {
	t.Helper()
	var panicked bool
	var msg string
	func() {
		defer func() {
			if r := recover(); r != nil {
				panicked = true
				if s, ok := r.(string); ok {
					msg = s
				} else if e, ok := r.(error); ok {
					msg = e.Error()
				}
			}
		}()
		fn()
	}()
	if !panicked {
		t.Fatalf("expected panic containing %q, but did not panic", substr)
	}
	if !strings.Contains(msg, substr) {
		t.Fatalf("expected panic containing %q, got %q", substr, msg)
	}
}

func TestUnauthorizedCallerRejected(cur realm, t *testing.T) {
	// Direct EOA call must panic.
	alice := testutils.TestAddress("alice")
	testing.SetRealm(testing.NewUserRealm(alice))
	assertPanicsContains(t, "unauthorized caller", func() {
		ApplyGovernedParam(cross(cur), 1, 2, 1, 2, "FeeBps", "250", "150")
	})

	// Rogue code realm call must also panic.
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/evil/rogue"))
	assertPanicsContains(t, "unauthorized caller", func() {
		ApplyGovernedParam(cross(cur), 1, 2, 1, 2, "FeeBps", "250", "150")
	})

	// Live value remains unchanged.
	val, ok := GetGovernedParam("FeeBps")
	uassert.True(t, ok)
	uassert.Equal(t, "250", val)
}

func TestAuthorizedGovernorCrossRealmMutationAndCAS(cur realm, t *testing.T) {
	// Simulate the authorized Colophon governor realm crossing into colophon_target.
	testing.SetRealm(testing.NewCodeRealm(authorizedGovernor))

	assertPanicsContains(t, "wrong authoritative charter or spec", func() {
		ApplyGovernedParam(cross(cur), 2, 3, 1, 2, "FeeBps", "250", "150")
	})

	// Stale expectedOldVal must fail CAS guard.
	assertPanicsContains(t, "CAS mismatch", func() {
		ApplyGovernedParam(cross(cur), 2, 3, 1, 2, "SandboxFeeBps", "999", "150")
	})

	// Out-of-bounds value must be rejected.
	assertPanicsContains(t, "outside safe bounds", func() {
		ApplyGovernedParam(cross(cur), 2, 3, 1, 2, "SandboxFeeBps", "250", "9500")
	})

	// Valid authorized mutation via GovernedTarget adapter succeeds atomically.
	Adapter().ApplyGovernedParam(cross(cur), 2, 3, 1, 2, "SandboxFeeBps", "250", "150")

	val, ok := GetGovernedParam("SandboxFeeBps")
	uassert.True(t, ok)
	uassert.Equal(t, "150", val)
	uassert.Equal(t, 1, ReceiptCount())

	// Replay with old CAS value fails.
	assertPanicsContains(t, "CAS mismatch", func() {
		ApplyGovernedParam(cross(cur), 2, 3, 1, 2, "SandboxFeeBps", "250", "100")
	})

	// JSON and Render outputs include new value and provenance receipt.
	j := GetTargetStateJSON()
	uassert.True(t, strings.Contains(j, `"value":"150"`))
	uassert.True(t, strings.Contains(j, `"oldVal":"250"`))

	md := Render("")
	uassert.True(t, strings.Contains(md, "`SandboxFeeBps`"))
	uassert.True(t, strings.Contains(md, "**`150`**"))
	uassert.True(t, strings.Contains(md, "PR #1"))
}
