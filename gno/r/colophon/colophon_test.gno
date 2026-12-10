package colophon

import (
	"chain"
	"chain/banker"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon_target"
)

func realmAddr() address {
	return chain.PackageAddress(colophonPkgPath)
}

func assertConservation(t *testing.T) {
	t.Helper()
	b := banker.NewReadonlyBanker()
	bankBal := b.GetCoin(realmAddr(), "ugnot")
	expected := TotalGovernanceTreasuryUgnot() + TotalClaimablePatronageUgnot()
	if bankBal != expected {
		t.Fatalf("CONSERVATION VIOLATION: bank=%d != govTreasury(%d) + claimablePatronage(%d) = %d",
			bankBal, TotalGovernanceTreasuryUgnot(), TotalClaimablePatronageUgnot(), expected)
	}
}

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

// depositJoin simulates a real EOA MsgCall with -send <ugnot> to JoinCharter
// (crediting the realm bank balance identically to the chain bank keeper).
func depositJoin(cur realm, user address, charterID, amountUgnot int64) int64 {
	coins := chain.NewCoins(chain.NewCoin("ugnot", amountUgnot))
	testing.IssueCoins(realmAddr(), coins)
	testing.SetRealm(testing.NewUserRealm(user))
	testing.SetOriginSend(coins)
	shares := JoinCharter(cross(cur), charterID)
	testing.SetOriginSend(nil)
	return shares
}

func depositTip(cur realm, user address, specID, amountUgnot int64) {
	coins := chain.NewCoins(chain.NewCoin("ugnot", amountUgnot))
	testing.IssueCoins(realmAddr(), coins)
	testing.SetRealm(testing.NewUserRealm(user))
	testing.SetOriginSend(coins)
	TipSpec(cross(cur), specID)
	testing.SetOriginSend(nil)
}

func TestJoinQuoteAndMinimum(t *testing.T) {
	c := mustGetCharter(2)
	originalShares, originalTreasury := c.TotalShares, c.GovernanceTreasuryUgnot
	defer func() {
		c.TotalShares, c.GovernanceTreasuryUgnot = originalShares, originalTreasury
	}()
	c.TotalShares, c.GovernanceTreasuryUgnot = 10000, 6000
	minted, reason := quoteJoin(c, 6000)
	if minted != 10000 || reason != "" {
		t.Fatalf("non-parity quote: minted=%d, reason=%q", minted, reason)
	}
	assertPanicsContains(t, "below the signed minimum", func() {
		joinCharter(2, c.Creator, 6000, 10001)
	})
	if c.TotalShares != 10000 || c.GovernanceTreasuryUgnot != 6000 {
		t.Fatal("a declined quote mutated charter accounting")
	}
	c.GovernanceTreasuryUgnot = 0
	if _, reason := quoteJoin(c, 6000); reason == "" {
		t.Fatal("a depleted charter with outstanding shares accepted fresh deposits")
	}
	c.TotalShares = 0
	if minted, reason := quoteJoin(c, 6000); minted != 6000 || reason != "" {
		t.Fatal("an empty charter must issue shares at 1:1")
	}
	c.TotalShares, c.GovernanceTreasuryUgnot = 1, 1000000
	if _, reason := quoteJoin(c, 1000); reason == "" {
		t.Fatal("zero-share quote was accepted")
	}
}

func TestNativePageLinks(t *testing.T) {
	offset, nav := pageInfo(1, 16, "charter/2/page/")
	if offset != 0 || !strings.Contains(nav, ":charter/2/page/2") {
		t.Fatalf("first page: offset=%d, navigation=%s", offset, nav)
	}
	offset, nav = pageInfo(999, 16, "charter/2/page/")
	if offset != 15 || !strings.Contains(nav, ":charter/2/page/1") || strings.Contains(nav, "Next page") {
		t.Fatalf("last page: offset=%d, navigation=%s", offset, nav)
	}
}

func TestGuardedJoinDirectCall(cur realm, t *testing.T) {
	member := testutils.TestAddress("guarded_join")
	coins := chain.NewCoins(chain.NewCoin("ugnot", 1000))
	testing.IssueCoins(realmAddr(), coins)
	testing.SetRealm(testing.NewUserRealm(member))
	testing.SetOriginSend(coins)
	minted := JoinCharterWithMinimum(cross(cur), 2, 1000)
	testing.SetOriginSend(nil)
	if minted != 1000 || !strings.Contains(GetMemberJSON(2, member.String()), `"shares":1000`) {
		t.Fatalf("guarded direct join issued %d shares", minted)
	}
	assertConservation(t)
}

func TestNativeCharterSecondPage(cur realm, t *testing.T) {
	for i := 1; i <= 16; i++ {
		code := "PAGE-TEST-" + strconv.Itoa(i)
		PublishSpec(cross(cur), 2, code, "Pagination case "+strconv.Itoa(i), "# Pagination check", "")
	}
	first := Render("charter/2")
	second := Render("charter/2/page/2")
	if !strings.Contains(first, "Next page") || strings.Contains(first, "Pagination case 16") ||
		!strings.Contains(second, "Pagination case 16") || !strings.Contains(second, "Previous page") {
		t.Fatal("native charter did not expose records beyond the first fifteen")
	}
}

func TestEndToEndAtomicExecutionRagequitAndPatronage(cur realm, t *testing.T) {
	alice := testutils.TestAddress("alice_e2e")
	bob := testutils.TestAddress("bob_e2e")
	carol := testutils.TestAddress("carol_e2e")

	// Initial seeded state verification.
	uassert.Equal(t, 2, charters.Size())
	uassert.Equal(t, 3, specs.Size())
	uassert.Equal(t, 1, prs.Size())
	assertConservation(t)

	// Live target starts at SandboxFeeBps = "250".
	fee, ok := colophon_target.GetGovernedParam("SandboxFeeBps")
	uassert.True(t, ok)
	uassert.Equal(t, "250", fee)

	// 1. Alice (400k) and Bob (200k) join tavern-sandbox (charterID=2).
	sAlice := depositJoin(cur, alice, 2, 400_000)
	sBob := depositJoin(cur, bob, 2, 200_000)
	uassert.Equal(t, int64(400_000), sAlice)
	uassert.Equal(t, int64(200_000), sBob)
	assertConservation(t)

	// 2. Alice allocates 350k shares onto seeded PR #1 (SandboxFeeBps: 250 -> 150).
	testing.SetRealm(testing.NewUserRealm(alice))
	AllocateStake(cross(cur), 1, 350_000)

	// 3. Advance 8 blocks (1 half-life in tavern-sandbox -> C ~ 175k > 15% of 600k = 90k!).
	testing.SkipHeights(8)
	testing.SetRealm(testing.NewUserRealm(carol)) // permissionless QueueTimelock
	QueueTimelock(cross(cur), 1)

	pr1 := mustGetPR(1)
	uassert.Equal(t, StatusTimelocked, pr1.Status)
	uassert.Equal(t, int64(600_000), pr1.QueuedShareSupply)
	queuedThreshold := pr1.QueuedThreshold

	// 4. YES-Backer Lock: Alice cannot withdraw stake OR burn locked shares during Timelock!
	testing.SetRealm(testing.NewUserRealm(alice))
	assertPanicsContains(t, "cannot withdraw stake while PR is TIMELOCKED", func() {
		AllocateStake(cross(cur), 1, 100_000)
	})
	assertPanicsContains(t, "locked during timelock", func() {
		Ragequit(cross(cur), 2, 100_000) // Alice has 400k shares, 350k locked -> max 50k ragequittable
	})

	// 5. Fake-Raid Purge Defense: PR author cannot cancel while TIMELOCKED!
	testing.SetRealm(testing.NewUserRealm(pr1.Author))
	assertPanicsContains(t, "cannot cancel a TIMELOCKED PR", func() {
		CancelPR(cross(cur), 1)
	})

	// 6. Dissenting non-backer Bob Ragequits 100k shares during Timelock & receives exact 100k ugnot!
	b := banker.NewReadonlyBanker()
	bobPre := b.GetCoin(bob, "ugnot")
	testing.SetRealm(testing.NewUserRealm(bob))
	payout := Ragequit(cross(cur), 2, 100_000)
	uassert.Equal(t, int64(100_000), payout)
	uassert.Equal(t, bobPre+100_000, b.GetCoin(bob, "ugnot"))
	uassert.Equal(t, int64(500_000), mustGetCharter(2).TotalShares)
	uassert.Equal(t, queuedThreshold, executionThreshold(mustGetCharter(2), pr1).Threshold)
	assertConservation(t)

	// 7. Early ExecutePR before TimelockEndHeight must revert.
	testing.SetRealm(testing.NewUserRealm(carol))
	assertPanicsContains(t, "timelock active until block", func() {
		ExecutePR(cross(cur), 1)
	})

	// 8. Advance past 6-block Timelock and execute atomically!
	testing.SkipHeights(6)
	testing.SetRealm(testing.NewUserRealm(carol)) // permissionless ExecutePR
	executed, reason := ExecutePR(cross(cur), 1)
	uassert.True(t, executed)
	uassert.Equal(t, "executed", reason)
	assertConservation(t)

	// 9. MAGIC MOMENT VERIFICATION: BOTH realms mutated atomically!
	rfc3 := mustGetSpec(3)
	uassert.Equal(t, int64(2), rfc3.Version)
	uassert.True(t, strings.Contains(rfc3.Content, "@param[SandboxFeeBps] = 150"))

	liveFeeAfter, ok := colophon_target.GetGovernedParam("SandboxFeeBps")
	uassert.True(t, ok)
	uassert.Equal(t, "150", liveFeeAfter)
	uassert.True(t, colophon_target.ReceiptCount() >= 1)

	// 10. Tip RFC-003 with prime-number 10,003 ugnot -> zero-dust 1-hop citation + co-author split!
	rfc1Author := mustGetSpec(1).Author
	claimPre := ClaimableOf(rfc1Author)
	depositTip(cur, carol, 3, 10_003)
	assertConservation(t)
	// Since genesisAuthor authored both RFC-001 and RFC-003, total credited must equal exact 10,003!
	uassert.Equal(t, claimPre+10_003, ClaimableOf(rfc1Author))

	// 11. Segregated patronage check: Bob ragequits his remaining 100k shares;
	// ClaimablePatronage MUST remain 100% untouched!
	testing.SetRealm(testing.NewUserRealm(bob))
	payout2 := Ragequit(cross(cur), 2, 100_000)
	uassert.Equal(t, int64(100_000), payout2)
	uassert.Equal(t, claimPre+10_003, ClaimableOf(rfc1Author))
	assertConservation(t)

	// 12. Author withdraws ClaimablePatronage cleanly!
	authorBankPre := b.GetCoin(rfc1Author, "ugnot")
	testing.SetRealm(testing.NewUserRealm(rfc1Author))
	claimed := ClaimPatronage(cross(cur))
	uassert.Equal(t, claimPre+10_003, claimed)
	uassert.Equal(t, authorBankPre+claimed, b.GetCoin(rfc1Author, "ugnot"))
	uassert.Equal(t, int64(0), ClaimableOf(rfc1Author))
	assertConservation(t)
}

func TestLiarPatchRejected(cur realm, t *testing.T) {
	eve := testutils.TestAddress("eve_attacker")
	spec := mustGetSpec(3)
	liveFee, _ := colophon_target.GetGovernedParam("SandboxFeeBps")

	// Synchronize a fresh spec with current liveFee so we test ParamBinding directly.
	body := spec.Content
	testing.SetRealm(testing.NewUserRealm(eve))
	specID := spec.ID

	// Attack 1: Markdown diff says 100, ActionSpec tries to set 2400!
	honestDiffText := strings.Replace(body, "@param[SandboxFeeBps] = "+liveFee, "@param[SandboxFeeBps] = 100", 1)
	assertPanicsContains(t, "Liar Patch rejected", func() {
		SubmitPatchPR(cross(cur), 2, specID, "Sneaky fee hike", "Looks harmless", honestDiffText, 0, 10,
			colophon_target.TargetPkgPath(), "SandboxFeeBps", liveFee, "2400")
	})

	// Attack 2: Prose-only diff with attached ActionSpec!
	proseOnly := body + "\nEditorial clarification."
	assertPanicsContains(t, "Liar Patch rejected", func() {
		SubmitPatchPR(cross(cur), 2, specID, "Prose only liar", "Hides action", proseOnly, 0, 10,
			colophon_target.TargetPkgPath(), "SandboxFeeBps", liveFee, "100")
	})

	// Attack 3: Duplicate @param line insertion!
	dupText := strings.Replace(body, "@param[SandboxFeeBps] = "+liveFee, "@param[SandboxFeeBps] = 100\n@param[SandboxFeeBps] = 2400", 1)
	assertPanicsContains(t, "Liar Patch rejected", func() {
		SubmitPatchPR(cross(cur), 2, specID, "Duplicate param", "Double insert", dupText, 0, 10,
			colophon_target.TargetPkgPath(), "SandboxFeeBps", liveFee, "100")
	})
}

func TestConcurrentPR_DisjointFastForwardAndOverlapRebase(cur realm, t *testing.T) {
	alice := testutils.TestAddress("alice_conc")
	testing.SetRealm(testing.NewUserRealm(alice))
	ch := CreateCharter(cross(cur), "conc-test", "Concurrency Charter", "Independent and dependent edits", 4, 2, 3000)
	depositJoin(cur, alice, ch, 1_000_000)

	base := "# Concurrent spec\n## Alpha\nA before 1\nA before 2\nA original\nA after 1\nA after 2\n## Beta\nB before 1\nB before 2\nB original\nB after 1\nB after 2\n## Gamma\n@depends[Alpha]\nC before 1\nC before 2\nC original\nC after 1\nC after 2"
	spec := PublishSpec(cross(cur), ch, "RFC-CONC", "Concurrent Spec", base, "1:500")
	a := SubmitPatchPR(cross(cur), ch, spec, "Edit Alpha", "Editorial", strings.Replace(base, "A original", "A revised", 1), 0, 0, "", "", "", "")
	b := SubmitPatchPR(cross(cur), ch, spec, "Edit Beta", "Editorial", strings.Replace(base, "B original", "B revised", 1), 0, 0, "", "", "", "")
	c := SubmitPatchPR(cross(cur), ch, spec, "Edit Gamma", "Editorial", strings.Replace(base, "C original", "C revised", 1), 0, 0, "", "", "", "")
	AllocateStake(cross(cur), a, 650_000)
	AllocateStake(cross(cur), b, 250_000)
	AllocateStake(cross(cur), c, 100_000)
	testing.SkipHeights(8)
	QueueTimelock(cross(cur), a)
	testing.SkipHeights(2)
	ok, _ := ExecutePR(cross(cur), a)
	uassert.True(t, ok)

	QueueTimelock(cross(cur), c)
	uassert.Equal(t, StatusNeedsRebase, mustGetPR(c).Status)
	curText := mustGetSpec(spec).Content
	RebasePR(cross(cur), c, strings.Replace(curText, "C original", "C revised", 1))
	uassert.Equal(t, int64(0), mustGetPR(c).TotalStaked)
	uassert.Equal(t, int64(0), mustGetPR(c).LastConviction)
	uassert.Equal(t, int64(0), getMember(mustGetCharter(ch), alice).allocationFor(c))

	QueueTimelock(cross(cur), b)
	testing.SkipHeights(2)
	ok, _ = ExecutePR(cross(cur), b)
	uassert.True(t, ok)
	uassert.True(t, mustGetPR(b).FastForwarded)
	uassert.Equal(t, int64(3), mustGetSpec(spec).Version)
}

func TestMinorityRagequitAutoVeto(cur realm, t *testing.T) {
	whale := testutils.TestAddress("whale_veto")
	minority := testutils.TestAddress("minority_veto")

	// Create charter with BetaMaxBps = 2500 (25%), HalfLife = 4, Timelock = 4.
	testing.SetRealm(testing.NewUserRealm(whale))
	chID := CreateCharter(cross(cur), "veto-test", "Auto-Veto Charter", "Tests Minority Ragequit solvency veto", 4, 4, 2500)

	// Whale deposits 650k (65%), Minority deposits 350k (35%) -> Treasury = 1,000,000 ugnot.
	depositJoin(cur, whale, chID, 650_000)
	depositJoin(cur, minority, chID, 350_000)
	assertConservation(t)

	testing.SetRealm(testing.NewUserRealm(whale))
	specID := PublishSpec(cross(cur), chID, "RFC-VETO", "Treasury Grant Spec", "# Grant Spec\nOriginal clause.", "")
	// Whale proposes a 160,000 ugnot grant (16% of 1M treasury -> u=0.64 -> passable before Ragequit!).
	prID := SubmitPatchPR(cross(cur), chID, specID, "Large 160k treasury grant", "Predatory grant", "# Grant Spec\nUpdated clause.", 160_000, 10, "", "", "", "")

	AllocateStake(cross(cur), prID, 650_000)
	testing.SkipHeights(20) // charge close to 650k > threshold (~450k)
	testing.SetRealm(testing.NewUserRealm(whale))
	QueueTimelock(cross(cur), prID)
	uassert.Equal(t, StatusTimelocked, mustGetPR(prID).Status)

	// Dissenting minority (350k shares = 35%) Ragequits during Timelock against 100% of 1M treasury!
	// Pending 160k grant MUST NOT be subtracted -> minority receives full 350,000 ugnot!
	testing.SetRealm(testing.NewUserRealm(minority))
	payout := Ragequit(cross(cur), chID, 350_000)
	uassert.Equal(t, int64(350_000), payout)
	uassert.Equal(t, int64(650_000), mustGetCharter(chID).GovernanceTreasuryUgnot)
	assertConservation(t)

	// Advance past Timelock -> post-exit ratio is 160k / 650k = 24.6% -> quadratic barrier > 100%!
	// ExecutePR MUST AUTO-VETO, release Timelock, unlock Whale's shares, and preserve 650k treasury!
	testing.SkipHeights(4)
	testing.SetRealm(testing.NewUserRealm(whale))
	executed, reason := ExecutePR(cross(cur), prID)
	uassert.False(t, executed)
	uassert.True(t, strings.Contains(reason, "auto-vetoed"))
	uassert.Equal(t, StatusAccumulating, mustGetPR(prID).Status)
	uassert.Equal(t, int64(0), mustGetCharter(chID).ActiveTimelockPRID)
	uassert.Equal(t, int64(650_000), mustGetCharter(chID).GovernanceTreasuryUgnot)
	assertConservation(t)
}

func TestAcyclicCitationValidationAndViews(cur realm, t *testing.T) {
	user := testutils.TestAddress("author_cit")
	testing.SetRealm(testing.NewUserRealm(user))

	// Reject self/future citation (citedSpecID >= nextSpecID).
	assertPanicsContains(t, "acyclic citation rule violated", func() {
		PublishSpec(cross(cur), 1, "RFC-BAD1", "Bad Self Cite", "content", "999:500")
	})
	// Reject > 2000 bps total citation split.
	assertPanicsContains(t, "exceeds max 2000 bps", func() {
		PublishSpec(cross(cur), 1, "RFC-BAD2", "Excess Bps", "content", "1:1500,2:600")
	})
	// Reject duplicate citation.
	assertPanicsContains(t, "duplicate citation", func() {
		PublishSpec(cross(cur), 1, "RFC-BAD3", "Dup Cite", "content", "1:500,1:500")
	})

	// Verify SeedFreshDemoCycle works cleanly after FeeBps changed earlier.
	demoPR := SeedFreshDemoCycle(cross(cur))
	uassert.True(t, demoPR > 1)

	// Verify ALL gnoweb Render routes & vm/qeval JSON/SVG helpers produce valid outputs!
	home := Render("")
	uassert.True(t, strings.Contains(home, "# Colophon"))
	uassert.True(t, strings.Contains(home, "/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon:charter/1"))
	uassert.False(t, strings.Contains(home, "](:")) // zero invalid bare-colon gnoweb links!

	chView := Render("charter/2")
	uassert.True(t, strings.Contains(chView, "tavern-sandbox"))

	specView := Render("spec/3")
	uassert.True(t, strings.Contains(specView, "data:image/svg+xml;base64,"))
	uassert.True(t, strings.Contains(specView, "Co-Author Provenance Ledger"))

	revView := Render("spec/3/v/1")
	uassert.True(t, strings.Contains(revView, "Revision `v1`"))

	prView := Render("pr/1")
	uassert.True(t, strings.Contains(prView, "data:image/svg+xml;base64,"))
	uassert.True(t, strings.Contains(prView, "```diff"))

	uassert.True(t, strings.Contains(GetOverviewJSON(), `"charters":[`))
	uassert.True(t, strings.Contains(GetCharterJSON(2), `"slug":"tavern-sandbox"`))
	uassert.True(t, strings.Contains(GetSpecJSON(3), `"coAuthors":[`))
	uassert.True(t, strings.Contains(GetPRJSON(1), `"unifiedDiff":`))
	uassert.True(t, strings.Contains(GetMemberJSON(2, user.String()), `"claimablePatronageUgnot":`))
	uassert.True(t, strings.HasPrefix(PreviewConvictionSVG(1), "<svg "))
	uassert.True(t, strings.HasPrefix(PreviewLineageSVG(3), "<svg "))
	uassert.True(t, strings.Contains(PreviewRagequitJSON(2, 50_000), `"payoutUgnot":`))

	diffPreview := PreviewDiffJSON(3, mustGetSpec(3).Content+"\nNew line", "", "", "", "", 0)
	uassert.True(t, strings.Contains(diffPreview, `"ok":true`))
}
