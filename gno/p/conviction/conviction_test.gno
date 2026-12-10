package conviction

import (
	"strings"
	"testing"
)

func TestAlphaFromHalfLifeAccuracy(t *testing.T) {
	halfLives := []int64{1, 2, 4, 8, 25, 100, 200, 1000}
	for _, h := range halfLives {
		alpha := AlphaFromHalfLife(h)
		if alpha <= 0 || alpha >= Scale {
			t.Fatalf("H=%d: alpha out of range: %d", h, alpha)
		}
		// alpha^H must equal ~0.5 * Scale (500_000_000) within 1000 parts in 1e9.
		half := PowScale(alpha, h)
		diff := half - Scale/2
		if diff < 0 {
			diff = -diff
		}
		if diff > 10_000 {
			t.Fatalf("H=%d: alpha=%d, alpha^H=%d deviates from 0.5e9 by %d", h, alpha, half, diff)
		}
	}
}

func TestStepEquivalenceAndHalfLifeCharging(t *testing.T) {
	p := FastSandboxParams() // HalfLifeBlocks = 8
	stake := int64(10_000_000)

	// Compare 1-block iterative stepping vs single O(log dh) jump over 24 blocks.
	iterC := int64(0)
	for step := 1; step <= 24; step++ {
		iterC = ComputeConviction(p, iterC, stake, 1)
	}
	jumpC := ComputeConviction(p, 0, stake, 24)

	// Allow tiny integer truncation drift (< 0.001% of stake across 24 steps).
	diff := iterC - jumpC
	if diff < 0 {
		diff = -diff
	}
	if diff > 100 {
		t.Fatalf("step-equivalence drift too large: iter=%d jump=%d diff=%d", iterC, jumpC, diff)
	}

	// After 1 half-life (8 blocks), conviction must be ~50% of stake.
	c1 := ComputeConviction(p, 0, stake, 8)
	if c1 < 4_999_000 || c1 > 5_001_000 {
		t.Fatalf("after 1 half-life expected ~5_000_000, got %d", c1)
	}
	// After 2 half-lives (16 blocks), conviction must be ~75% of stake.
	c2 := ComputeConviction(p, 0, stake, 16)
	if c2 < 7_499_000 || c2 > 7_501_000 {
		t.Fatalf("after 2 half-lives expected ~7_500_000, got %d", c2)
	}
	// Decay when stake drops to 0: after 8 blocks, c2 halves to ~37.5%.
	cDecay := ComputeConviction(p, c2, 0, 8)
	if cDecay < 3_749_000 || cDecay > 3_751_000 {
		t.Fatalf("after 1 half-life decay expected ~3_750_000, got %d", cDecay)
	}
}

func TestOverflowProofLargeBalancesAndExtremeDeltaH(t *testing.T) {
	p := DefaultCoreParams() // HalfLifeBlocks = 200
	// Huge stake near MaxInt64 (e.g., 5e18 ugnot = 5 trillion GNOT!)
	hugeStake := int64(5_000_000_000_000_000_000)

	// Extreme deltaH = 10_000_000 blocks must converge smoothly to hugeStake without overflow.
	cExtreme := ComputeConviction(p, 0, hugeStake, 10_000_000)
	if cExtreme != hugeStake {
		t.Fatalf("expected convergence to hugeStake=%d, got %d", hugeStake, cExtreme)
	}

	// Mid-flight at 200 blocks with hugeStake must be ~50% of hugeStake without overflow.
	cHalf := ComputeConviction(p, 0, hugeStake, 200)
	wantHalf := hugeStake / 2
	drift := cHalf - wantHalf
	if drift < 0 {
		drift = -drift
	}
	if drift > hugeStake/10000 {
		t.Fatalf("hugeStake half-life inaccurate: got %d want ~%d", cHalf, wantHalf)
	}

	// MulScale near MaxInt64 must not overflow.
	m := MulScale(MaxInt64, Scale-1)
	if m <= 0 || m >= MaxInt64 {
		t.Fatalf("MulScale overflowed near MaxInt64: got %d", m)
	}

	// Ragequit payout on 10^15 * 10^15 must not overflow.
	payout, ok := ComputeRagequitPayout(250_000_000_000_000, 1_000_000_000_000_000, 4_000_000_000_000_000)
	if !ok || payout != 1_000_000_000_000_000 {
		t.Fatalf("ComputeRagequitPayout 128-bit failed: payout=%d ok=%v", payout, ok)
	}
}

func TestTwoDimensionalThresholdCurveAndRagequitVeto(t *testing.T) {
	p := DefaultCoreParams() // Editorial=500bps, Executable=1500bps, BetaMax=2500bps, Rho=800bps
	treasury := int64(10_000_000)
	totalShares := int64(10_000_000)

	// 1. Editorial PR with 0 spend -> exact 5% floor (500 bps).
	ed := ComputeThreshold(p, TierEditorial, 0, treasury, totalShares)
	if !ed.Passable || ed.RequiredBps != 500 || ed.Threshold != 500_000 {
		t.Fatalf("editorial floor mismatch: %+v", ed)
	}

	// 2. Executable PR with 0 spend -> exact 15% floor (1500 bps).
	ex0 := ComputeThreshold(p, TierExecutable, 0, treasury, totalShares)
	if !ex0.Passable || ex0.RequiredBps != 1500 || ex0.Threshold != 1_500_000 {
		t.Fatalf("executable floor mismatch: %+v", ex0)
	}

	// 3. Monotonic quadratic growth with spend ratio.
	ex5 := ComputeThreshold(p, TierExecutable, 500_000, treasury, totalShares)    // 5% of treasury (u=0.2)
	ex12 := ComputeThreshold(p, TierExecutable, 1_250_000, treasury, totalShares) // 12.5% of treasury (u=0.5)
	ex20 := ComputeThreshold(p, TierExecutable, 2_000_000, treasury, totalShares) // 20% of treasury (u=0.8)
	if !(ex0.Threshold < ex5.Threshold && ex5.Threshold < ex12.Threshold && ex12.Threshold < ex20.Threshold) {
		t.Fatalf("threshold not strictly increasing with spend: %d, %d, %d, %d",
			ex0.Threshold, ex5.Threshold, ex12.Threshold, ex20.Threshold)
	}
	if !ex5.Passable || !ex12.Passable {
		t.Fatalf("moderate spends should be passable: ex5=%+v ex12=%+v", ex5, ex12)
	}
	if ex20.Passable {
		t.Fatalf("near-cap 20%% spend (u=0.8) should hit quadratic barrier (>100%%): %+v", ex20)
	}

	// 4. Exceeding beta_max (25%) is strictly unpassable.
	overCap := ComputeThreshold(p, TierExecutable, 2_500_000, treasury, totalShares)
	if overCap.WithinSpendCap || overCap.Passable {
		t.Fatalf("spend at/above beta_max must fail cap check: %+v", overCap)
	}

	// 5. Minority Ragequit auto-veto scenario:
	// Request 1.5M out of 10M treasury (15%, u=0.6) -> passable initially.
	preRQ := ComputeThreshold(p, TierExecutable, 1_500_000, 10_000_000, 10_000_000)
	if !preRQ.Passable {
		t.Fatalf("expected 15%% spend to be passable before Ragequit: %+v", preRQ)
	}
	// 35% minority exits via Ragequit -> treasury & shares fall to 6.5M.
	// Post-exit ratio is 1.5M / 6.5M = 23.08% (u=0.923) -> quadratic barrier vetoes it!
	postRQ := ComputeThreshold(p, TierExecutable, 1_500_000, 6_500_000, 6_500_000)
	if postRQ.Passable {
		t.Fatalf("expected post-Ragequit solvency/quadratic barrier to veto PR: %+v", postRQ)
	}
}

func TestBlocksToThresholdAndSVG(t *testing.T) {
	p := FastSandboxParams()
	stake := int64(2_000_000)
	th := int64(1_500_000) // 75% of stake -> exact 2 half-lives = 16 blocks!

	eta, ok := BlocksToThreshold(p, 0, stake, th)
	if !ok {
		t.Fatalf("expected reachable threshold")
	}
	if eta < 15 || eta > 17 {
		t.Fatalf("expected ~16 blocks (2 half-lives), got %d", eta)
	}

	// Unreachable when stake < threshold.
	if _, ok := BlocksToThreshold(p, 0, 1_000_000, 1_500_000); ok {
		t.Fatalf("expected unreachable when stake < threshold")
	}

	svg := RenderConvictionSVG("PR #1 Conviction Trajectory", p, 1530620, 900_000, stake, th, 4_000_000, "ACCUMULATING")
	if !strings.HasPrefix(svg, "<svg ") || !strings.HasSuffix(svg, "</svg>") {
		t.Fatalf("invalid SVG envelope")
	}
	if !strings.Contains(svg, "PR #1 Conviction Trajectory") || !strings.Contains(svg, "ACCUMULATING") {
		t.Fatalf("missing SVG content")
	}
}
