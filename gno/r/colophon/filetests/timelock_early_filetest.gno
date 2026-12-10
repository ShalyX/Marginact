// PKGPATH: gno.land/r/test/colophon_timelock_early

package colophon_timelock_early

import (
	"chain"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon"
)

func main(cur realm) {
	testing.SetHeight(1000)
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("timelock_backer")))
	deposit := chain.NewCoins(chain.NewCoin("ugnot", 400000))
	governor := chain.PackageAddress("gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon")
	testing.IssueCoins(governor, deposit)
	testing.SetOriginSend(deposit)
	colophon.JoinCharterWithMinimum(cross(cur), 2, 400000)
	testing.SetOriginSend(nil)
	colophon.AllocateStake(cross(cur), 1, 350000)
	testing.SkipHeights(8)
	colophon.QueueTimelock(cross(cur), 1)
	colophon.ExecutePR(cross(cur), 1)
}

// Error:
// colophon: timelock active until block 1014 (current 1008)
