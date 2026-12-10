// PKGPATH: gno.land/r/test/marginact_allocation_limit

package marginact_allocation_limit

import (
	"chain"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon"
)

func main(cur realm) {
	member := testutils.TestAddress("allocation_member")
	testing.SetRealm(testing.NewUserRealm(member))
	deposit := chain.NewCoins(chain.NewCoin("ugnot", 100000))
	governor := chain.PackageAddress("gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon")
	testing.IssueCoins(governor, deposit)
	testing.SetOriginSend(deposit)
	colophon.JoinCharterWithMinimum(cross(cur), 2, 100000)
	testing.SetOriginSend(nil)

	spec := colophon.PublishSpec(cross(cur), 2, "ALLOC-TEST", "Allocation test", "Original text.", "")
	var first, thirteenth int64
	for i := 1; i <= 13; i++ {
		text := "Proposed version " + strconv.Itoa(i)
		pr := colophon.SubmitPatchPR(cross(cur), 2, spec, text, "Allocation boundary.", text, 0, 1, "", "", "", "")
		if i == 1 {
			first = pr
		}
		if i < 13 {
			colophon.AllocateStake(cross(cur), pr, 1000)
		} else {
			thirteenth = pr
		}
	}
	colophon.AllocateStake(cross(cur), first, 2000)
	if !strings.Contains(colophon.GetMemberJSON(2, member.String()), `"totalAllocated":13000`) {
		panic("an existing allocation could not be updated at the limit")
	}
	colophon.AllocateStake(cross(cur), thirteenth, 1000)
}

// Error:
// colophon: member exceeds MaxActiveAllocationsPerMember (12)
