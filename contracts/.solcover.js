// Coverage instruments every statement, which pushes the biggest functions over the EVM stack limit; the Yul optimizer
// settings below keep them compiling under instrumentation (production builds are unaffected).
module.exports = {
  configureYulOptimizer: true,
  solcOptimizerDetails: { peephole: false, inliner: false, jumpdestRemover: false, orderLiterals: true, deduplicate: false, cse: false, constantOptimizer: false, yul: true, yulDetails: { stackAllocation: true, optimizerSteps: "" } },
  skipFiles: ["mocks/", "test/"]
};
