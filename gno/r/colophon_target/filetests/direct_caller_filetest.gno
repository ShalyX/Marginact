// PKGPATH: gno.land/r/test/colophon_direct_caller

package colophon_direct_caller

import (
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon_target"
)

func main(cur realm) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("direct_target_caller")))
	colophon_target.ApplyGovernedParam(cross(cur), 2, 3, 1, 2, "SandboxFeeBps", "250", "150")
}

// Error:
// colophon_target: unauthorized caller "" (expected governor "gno.land/r/g1d3ms9j23a7qa98lqd9ycsmqgx9x3nk5zlkl5nn/colophon")
