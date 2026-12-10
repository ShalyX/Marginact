// PKGPATH: gno.land/r/test/marginact_release_journey

package marginact_release_journey

import (
	"chain"
	"chain/banker"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/ufmt/v0"
	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon"
	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon_target"
)

func assertConservation() {
	governor := chain.PackageAddress("gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon")
	balance := banker.NewReadonlyBanker().GetCoin(governor, "ugnot")
	if balance != colophon.TotalGovernanceTreasuryUgnot()+colophon.TotalClaimablePatronageUgnot() {
		panic("governor balance and accounting disagree")
	}
}

func main(cur realm) {
	backer := testutils.TestAddress("release_backer")
	dissenter := testutils.TestAddress("release_dissenter")
	governor := chain.PackageAddress("gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon")
	testing.SetRealm(testing.NewUserRealm(backer))
	deposit := chain.NewCoins(chain.NewCoin("ugnot", 400000))
	testing.IssueCoins(governor, deposit)
	testing.SetOriginSend(deposit)
	if minted := colophon.JoinCharterWithMinimum(cross(cur), 2, 400000); minted != 400000 {
		panic(ufmt.Sprintf("unexpected backer share count %d", minted))
	}
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(dissenter))
	deposit = chain.NewCoins(chain.NewCoin("ugnot", 200000))
	testing.IssueCoins(governor, deposit)
	testing.SetOriginSend(deposit)
	if minted := colophon.JoinCharterWithMinimum(cross(cur), 2, 200000); minted != 200000 {
		panic(ufmt.Sprintf("unexpected dissenter share count %d", minted))
	}
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(backer))
	colophon.AllocateStake(cross(cur), 1, 350000)
	testing.SkipHeights(8)
	colophon.QueueTimelock(cross(cur), 1)
	pr := colophon.GetPRJSON(1)
	if !strings.Contains(pr, `"status":"TIMELOCKED"`) || !strings.Contains(pr, `"queuedShareSupply":600000`) {
		panic(ufmt.Sprintf("expected timelock with original share supply: %s", colophon.GetPRJSON(1)))
	}
	testing.SetRealm(testing.NewUserRealm(dissenter))
	if paid := colophon.Ragequit(cross(cur), 2, 100000); paid != 100000 {
		panic(ufmt.Sprintf("unexpected minority payout %d", paid))
	}
	assertConservation()
	testing.SkipHeights(6)
	testing.SetRealm(testing.NewUserRealm(backer))
	if executed, reason := colophon.ExecutePR(cross(cur), 1); !executed {
		panic(ufmt.Sprintf("execution failed: %s", reason))
	}
	spec := colophon.GetSpecJSON(3)
	value, found := colophon_target.GetGovernedParam("SandboxFeeBps")
	if !found || value != "150" || !strings.Contains(spec, `"version":2`) || !strings.Contains(spec, "@param[SandboxFeeBps] = 150") ||
		colophon_target.ReceiptCount() != 1 {
		panic(ufmt.Sprintf("unexpected paired result: spec=%s, value=%q, receipts=%d", spec, value, colophon_target.ReceiptCount()))
	}
	assertConservation()
	println("Guarded join, minority payout and paired commit passed")

	upstream := colophon.PublishSpec(cross(cur), 2, "ROYALTY-BASE", "Measurement basis", "Published upstream definition.", "")
	testing.SetRealm(testing.NewUserRealm(dissenter))
	derived := colophon.PublishSpec(cross(cur), 2, "ROYALTY-DERIVED", "Applied measurement",
		"Published specification with an upstream citation.", strconv.FormatInt(upstream, 10)+":500")
	tip := chain.NewCoins(chain.NewCoin("ugnot", 10003))
	testing.IssueCoins(governor, tip)
	testing.SetOriginSend(tip)
	colophon.TipSpec(cross(cur), derived)
	testing.SetOriginSend(nil)
	if colophon.ClaimableOf(backer) != 500 || colophon.ClaimableOf(dissenter) != 9503 {
		panic("citation and author credits do not conserve the tip")
	}
	if paid := colophon.ClaimPatronage(cross(cur)); paid != 9503 {
		panic("unexpected derived author payout")
	}
	testing.SetRealm(testing.NewUserRealm(backer))
	if paid := colophon.ClaimPatronage(cross(cur)); paid != 500 {
		panic("unexpected upstream author payout")
	}
	if colophon.ClaimableOf(backer) != 0 || colophon.ClaimableOf(dissenter) != 0 ||
		colophon.TotalClaimablePatronageUgnot() != 0 {
		panic("a paid claim still has an outstanding balance")
	}
	assertConservation()
	println("Citation and author claims conserved all 10003 ugnot")

	testing.SetRealm(testing.NewUserRealm(backer))
	vetoCharter := colophon.CreateCharter(cross(cur), "release-veto", "Release veto",
		"Exercise the treasury threshold after minority exit.", 4, 4, 2500)
	deposit = chain.NewCoins(chain.NewCoin("ugnot", 650000))
	testing.IssueCoins(governor, deposit)
	testing.SetOriginSend(deposit)
	colophon.JoinCharterWithMinimum(cross(cur), vetoCharter, 650000)
	testing.SetOriginSend(nil)

	testing.SetRealm(testing.NewUserRealm(dissenter))
	deposit = chain.NewCoins(chain.NewCoin("ugnot", 350000))
	testing.IssueCoins(governor, deposit)
	testing.SetOriginSend(deposit)
	colophon.JoinCharterWithMinimum(cross(cur), vetoCharter, 350000)
	testing.SetOriginSend(nil)

	testing.SetRealm(testing.NewUserRealm(backer))
	vetoSpec := colophon.PublishSpec(cross(cur), vetoCharter, "RELEASE-VETO", "Treasury proposal", "Original text.", "")
	vetoPR := colophon.SubmitPatchPR(cross(cur), vetoCharter, vetoSpec, "Treasury proposal", "Check the live threshold.",
		"Revised text.", 160000, 10, "", "", "", "")
	colophon.AllocateStake(cross(cur), vetoPR, 650000)
	testing.SkipHeights(20)
	colophon.QueueTimelock(cross(cur), vetoPR)
	testing.SetRealm(testing.NewUserRealm(dissenter))
	if colophon.Ragequit(cross(cur), vetoCharter, 350000) != 350000 {
		panic("pending grant changed the minority payout")
	}
	testing.SkipHeights(4)
	testing.SetRealm(testing.NewUserRealm(backer))
	if committed, reason := colophon.ExecutePR(cross(cur), vetoPR); committed || !strings.Contains(reason, "auto-vetoed") {
		panic(ufmt.Sprintf("expected post-exit veto, got %v: %s", committed, reason))
	}
	if !strings.Contains(colophon.GetCharterJSON(vetoCharter), `"governanceTreasuryUgnot":650000`) ||
		!strings.Contains(colophon.GetSpecJSON(vetoSpec), `"version":1`) {
		panic("veto changed treasury or specification")
	}
	assertConservation()
	println("Minority exit raised the threshold and vetoed the grant")

	colophon.ClaimPatronage(cross(cur))
}

// Output:
// Guarded join, minority payout and paired commit passed
// Citation and author claims conserved all 10003 ugnot
// Minority exit raised the threshold and vetoed the grant

// Error:
// colophon: no claimable patronage balance
