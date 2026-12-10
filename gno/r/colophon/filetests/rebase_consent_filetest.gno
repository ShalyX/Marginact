// PKGPATH: gno.land/r/test/colophon_rebase_consent

package colophon_rebase_consent

import (
	"chain"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon"
)

func main(cur realm) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("consent_author")))
	charter := colophon.CreateCharter(cross(cur), "consent-check", "Consent check", "Independent and dependent edits.", 4, 2, 3000)
	deposit := chain.NewCoins(chain.NewCoin("ugnot", 1000000))
	testing.IssueCoins(chain.PackageAddress("gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon"), deposit)
	testing.SetOriginSend(deposit)
	colophon.JoinCharterWithMinimum(cross(cur), charter, 1000000)
	testing.SetOriginSend(nil)

	base := "# Concurrent spec\n## Alpha\nA before 1\nA before 2\nA original\nA after 1\nA after 2\n## Beta\nB before 1\nB before 2\nB original\nB after 1\nB after 2\n## Gamma\n@depends[Alpha]\nC before 1\nC before 2\nC original\nC after 1\nC after 2"
	spec := colophon.PublishSpec(cross(cur), charter, "CONSENT-1", "Concurrent spec", base, "")
	alpha := colophon.SubmitPatchPR(cross(cur), charter, spec, "Alpha", "Editorial", strings.Replace(base, "A original", "A revised", 1), 0, 0, "", "", "", "")
	beta := colophon.SubmitPatchPR(cross(cur), charter, spec, "Beta", "Editorial", strings.Replace(base, "B original", "B revised", 1), 0, 0, "", "", "", "")
	gamma := colophon.SubmitPatchPR(cross(cur), charter, spec, "Gamma", "Editorial", strings.Replace(base, "C original", "C revised", 1), 0, 0, "", "", "", "")
	colophon.AllocateStake(cross(cur), alpha, 550000)
	colophon.AllocateStake(cross(cur), beta, 250000)
	colophon.AllocateStake(cross(cur), gamma, 200000)
	testing.SkipHeights(8)
	colophon.QueueTimelock(cross(cur), alpha)
	testing.SkipHeights(2)
	if committed, _ := colophon.ExecutePR(cross(cur), alpha); !committed {
		panic("alpha did not execute")
	}

	colophon.QueueTimelock(cross(cur), gamma)
	if !strings.Contains(colophon.GetPRJSON(gamma), `"status":"NEEDS_REBASE"`) {
		panic("dependent edit retained consent")
	}
	revised := strings.Replace(base, "A original", "A revised", 1)
	colophon.RebasePR(cross(cur), gamma, strings.Replace(revised, "C original", "C revised", 1))
	if !strings.Contains(colophon.GetPRJSON(gamma), `"totalStaked":0`) {
		panic("author rebase retained the old allocation")
	}

	colophon.QueueTimelock(cross(cur), beta)
	testing.SkipHeights(2)
	if committed, _ := colophon.ExecutePR(cross(cur), beta); !committed ||
		!strings.Contains(colophon.GetPRJSON(beta), `"fastForwarded":true`) {
		panic("independent edit failed to execute with its original allocation")
	}

	colophon.AllocateStake(cross(cur), gamma, 200000)
	testing.SkipHeights(8)
	colophon.QueueTimelock(cross(cur), gamma)
	testing.SkipHeights(2)
	if committed, _ := colophon.ExecutePR(cross(cur), gamma); !committed {
		panic("the rebased amendment failed after renewed support")
	}
	proof := colophon.GetSpecJSON(spec)
	if !strings.Contains(proof, "A revised") || !strings.Contains(proof, "B revised") ||
		!strings.Contains(proof, "C revised") || !strings.Contains(proof, `"version":4`) {
		panic("canonical revision does not contain all three enacted changes")
	}
	println("Independent edit retained consent and rebased edit enacted after renewed support")
}

// Output:
// Independent edit retained consent and rebased edit enacted after renewed support
