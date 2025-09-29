// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {SepoliaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/**
 * @title GiveReward
 * @notice A simple tipping contract that forwards ETH/ERC20 directly to creators
 *         while keeping on-chain, queryable totals as FHE-encrypted values and emitting events for history.
 * @dev    Uses FHEVM types and operations to store totals as `euint64`. Frontend decrypts via relayer-sdk/mock.
 */
contract GiveReward is ReentrancyGuard, SepoliaConfig {
    using SafeERC20 for IERC20;

    // The zero address is used to represent native ETH in mappings
    address public constant NATIVE_TOKEN = address(0);

    // creator => token => total amount received (FHE-encrypted)
    mapping(address => mapping(address => euint64)) private creatorTokenToTotalReceived;

    event TippedETH(address indexed from, address indexed to, uint256 amount);
    event TippedERC20(address indexed from, address indexed to, address indexed token, uint256 amount);

    /**
     * @notice Tip ETH directly to a creator address.
     * @param creator The creator's address to receive funds.
     */
    function tipETH(address creator) external payable nonReentrant {
        require(creator != address(0), "invalid creator");
        require(msg.value > 0, "no value");

        // Update encrypted total: add msg.value (as euint64)
        euint64 current = creatorTokenToTotalReceived[creator][NATIVE_TOKEN];
        euint64 delta = FHE.asEuint64(uint64(msg.value));
        euint64 updated = FHE.add(current, delta);
        creatorTokenToTotalReceived[creator][NATIVE_TOKEN] = updated;

        // Grant decryption rights to creator and sender
        FHE.allowThis(updated);
        FHE.allow(updated, msg.sender);
        FHE.allow(updated, creator);

        // Interactions: forward ETH
        (bool ok, ) = payable(creator).call{value: msg.value}("");
        require(ok, "transfer failed");

        emit TippedETH(msg.sender, creator, msg.value);
    }

    /**
     * @notice Tip ERC20 token to a creator address.
     * @dev    Sender must have approved this contract to spend `amount` of `token`.
     * @param token   The ERC20 token address.
     * @param creator The creator's address to receive tokens.
     * @param amount  The token amount to tip.
     */
    function tipERC20(address token, address creator, uint256 amount) external nonReentrant {
        require(token != address(0), "invalid token");
        require(creator != address(0), "invalid creator");
        require(amount > 0, "no amount");

        // Transfer tokens first to ensure revert on failure and avoid accounting drift
        IERC20(token).safeTransferFrom(msg.sender, creator, amount);

        // Update encrypted total: add amount (as euint64)
        euint64 current = creatorTokenToTotalReceived[creator][token];
        euint64 delta = FHE.asEuint64(uint64(amount));
        euint64 updated = FHE.add(current, delta);
        creatorTokenToTotalReceived[creator][token] = updated;

        // Grant decryption rights to creator and sender
        FHE.allowThis(updated);
        FHE.allow(updated, msg.sender);
        FHE.allow(updated, creator);

        emit TippedERC20(msg.sender, creator, token, amount);
    }

    /**
     * @notice Returns the encrypted total amount a creator has received for a token.
     * @dev token == address(0) for native ETH. Returns euint256 (bytes32 handle).
     */
    function getTotalReceived(address creator, address token) external view returns (euint64) {
        return creatorTokenToTotalReceived[creator][token];
    }
}


