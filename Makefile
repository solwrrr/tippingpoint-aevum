.PHONY: install test fork-test deploy-local deploy-aevum web agent-pledge clean

AEVUM_RPC ?= https://rpc-test.qday.info
TUSD8_AEVUM ?= 0x456569838f1d43009A91ebA4263147Afd7233483

install:
	cd contracts && forge install foundry-rs/forge-std || true
	cd web && npm install
	cd agent && npm install

test:
	cd contracts && forge test -vvv

fork-test:
	cd contracts && forge test --match-path test/AevumFork.t.sol --fork-url $(AEVUM_RPC) -vvv

deploy-aevum:
	@test -n "$(PRIVATE_KEY)" || (echo "Set PRIVATE_KEY=0x... (funded with tQDAY from QDay Discord /faucet)" && exit 1)
	cd contracts && TUSD8_ADDRESS=$(TUSD8_AEVUM) forge script script/DeployTippingPoint.s.sol:DeployTippingPoint \
		--rpc-url $(AEVUM_RPC) \
		--private-key $(PRIVATE_KEY) \
		--broadcast -vvv

demo-onchain:
	@test -n "$(PRIVATE_KEY)" || (echo "Set PRIVATE_KEY=0x..." && exit 1)
	@test -n "$(TIPPINGPOINT_ADDRESS)" || (echo "Set TIPPINGPOINT_ADDRESS=0x..." && exit 1)
	cd contracts && forge script script/DemoFlow.s.sol:DemoFlow \
		--rpc-url $(AEVUM_RPC) \
		--private-key $(PRIVATE_KEY) \
		--broadcast -vvv

web:
	cd web && npm run dev

agent-pledge:
	cd agent && npm run pledge
