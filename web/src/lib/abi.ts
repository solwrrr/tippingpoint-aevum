export const TUSD8_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "authorizationState",
    stateMutability: "view",
    inputs: [
      { name: "authorizer", type: "address" },
      { name: "nonce", type: "bytes32" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "cancelAuthorization",
    stateMutability: "nonpayable",
    inputs: [
      { name: "authorizer", type: "address" },
      { name: "nonce", type: "bytes32" },
      { name: "v", type: "uint8" },
      { name: "r", type: "bytes32" },
      { name: "s", type: "bytes32" },
    ],
    outputs: [],
  },
] as const;

export const TIPPINGPOINT_ABI = [
  {
    type: "function",
    name: "nextCampaignId",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "requiredBond",
    stateMutability: "pure",
    inputs: [{ name: "goal", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "pledgeNonce",
    stateMutability: "view",
    inputs: [
      { name: "campaignId", type: "uint256" },
      { name: "backer", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "getCampaign",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "creator", type: "address" },
          { name: "beneficiary", type: "address" },
          { name: "goal", type: "uint256" },
          { name: "maxCap", type: "uint256" },
          { name: "bondAmount", type: "uint256" },
          { name: "createdAt", type: "uint64" },
          { name: "deadline", type: "uint64" },
          { name: "status", type: "uint8" },
          { name: "bondRefunded", type: "bool" },
          { name: "totalSettled", type: "uint256" },
          { name: "settledCount", type: "uint32" },
          { name: "metadataURI", type: "string" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "checkPledges",
    stateMutability: "view",
    inputs: [
      { name: "campaignId", type: "uint256" },
      {
        name: "items",
        type: "tuple[]",
        components: [
          { name: "backer", type: "address" },
          { name: "amount", type: "uint256" },
        ],
      },
    ],
    outputs: [
      {
        type: "tuple[]",
        components: [
          { name: "currentBalance", type: "uint256" },
          { name: "nonceUsedOrRevoked", type: "bool" },
          { name: "isSolvent", type: "bool" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "createCampaign",
    stateMutability: "nonpayable",
    inputs: [
      { name: "beneficiary", type: "address" },
      { name: "goal", type: "uint256" },
      { name: "maxCap", type: "uint256" },
      { name: "deadline", type: "uint64" },
      { name: "metadataURI", type: "string" },
    ],
    outputs: [{ name: "campaignId", type: "uint256" }],
  },
  {
    type: "function",
    name: "executeCampaign",
    stateMutability: "nonpayable",
    inputs: [
      { name: "campaignId", type: "uint256" },
      {
        name: "pledges",
        type: "tuple[]",
        components: [
          { name: "backer", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "validAfter", type: "uint256" },
          { name: "validBefore", type: "uint256" },
          { name: "v", type: "uint8" },
          { name: "r", type: "bytes32" },
          { name: "s", type: "bytes32" },
        ],
      },
    ],
    outputs: [
      { name: "totalSettled", type: "uint256" },
      { name: "settledCount", type: "uint32" },
      { name: "skippedCount", type: "uint32" },
    ],
  },
  {
    type: "function",
    name: "cancelCampaign",
    stateMutability: "nonpayable",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "reclaimExpiredBond",
    stateMutability: "nonpayable",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [],
  },
] as const;
