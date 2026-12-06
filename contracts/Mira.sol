// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MiraTestToken is ERC20 {
    constructor() ERC20("MIRA Test Token", "MIRA") {
        _mint(msg.sender, 100_000 ether);
    }
}

contract ProviderRegistry {
    struct Provider {
        address account;
        uint16 capabilities;
        bool active;
        bytes32 service;
    }

    error InvalidProvider();
    event ProviderUpdated(uint256 indexed id, address indexed account, bytes32 service, uint16 mask, bool active);

    uint256 public providerCount;
    mapping(address => uint256) public providerId;
    mapping(uint256 => Provider) private providers;

    function register(bytes32 service, uint16 mask) external returns (uint256 id) {
        if (service == 0 || mask == 0 || mask > 1023 || providerId[msg.sender] != 0) revert InvalidProvider();
        id = ++providerCount;
        providerId[msg.sender] = id;
        providers[id] = Provider(msg.sender, mask, true, service);
        emit ProviderUpdated(id, msg.sender, service, mask, true);
    }

    function setActive(bool active) external {
        uint256 id = providerId[msg.sender];
        if (id == 0) revert InvalidProvider();
        Provider storage provider = providers[id];
        provider.active = active;
        emit ProviderUpdated(id, msg.sender, provider.service, provider.capabilities, active);
    }

    function getProvider(uint256 id) external view returns (Provider memory) {
        return providers[id];
    }
}

contract ProcurementEscrow {
    enum Status { None, Funded, Submitted, Completed, Rejected, Expired }

    struct Run {
        address owner;
        address agent;
        address evaluator;
        uint256 available;
        uint256 reserved;
        uint256 spent;
        bool closed;
        bytes32 policy;
    }

    struct Job {
        bytes32 runId;
        address provider;
        uint256 amount;
        uint256 deadline;
        Status status;
        bytes32 quote;
        bytes32 dataset;
        bytes32 evaluation;
    }

    error Unauthorized();
    error InvalidTerms();
    error InvalidState();
    error BudgetExceeded();
    error TransferFailed();

    event RunOpened(bytes32 indexed id, bytes32 policy, uint256 budget);
    event JobFunded(bytes32 indexed id, bytes32 indexed runId, address indexed provider, uint256 amount, bytes32 quote);
    event WorkSubmitted(bytes32 indexed id, bytes32 dataset);
    event JobSettled(bytes32 indexed id, Status status, bytes32 evaluation);
    event RunClosed(bytes32 indexed id, uint256 returnedAmount);

    IERC20 public immutable token;
    ProviderRegistry public immutable registry;
    mapping(bytes32 => Run) private runs;
    mapping(bytes32 => Job) private jobs;

    constructor(IERC20 testToken, ProviderRegistry providerRegistry) {
        if (address(testToken).code.length == 0 || address(providerRegistry).code.length == 0) revert InvalidTerms();
        token = testToken;
        registry = providerRegistry;
    }

    function openRun(bytes32 id, address agent, address evaluator, uint256 budget, bytes32 policy) external {
        if (id == 0 || policy == 0 || budget == 0 || agent == address(0) || evaluator == address(0)) revert InvalidTerms();
        if (agent == msg.sender || evaluator == msg.sender || evaluator == agent) revert InvalidTerms();
        if (runs[id].owner != address(0)) revert InvalidState();
        runs[id] = Run(msg.sender, agent, evaluator, budget, 0, 0, false, policy);
        if (!token.transferFrom(msg.sender, address(this), budget)) revert TransferFailed();
        emit RunOpened(id, policy, budget);
    }

    function createJob(bytes32 runId, bytes32 id, uint256 providerId, bytes32 quote, bytes32 policy,
        uint256 amount, uint256 deadline) external {
        Run storage run = runs[runId];
        if (msg.sender != run.agent) revert Unauthorized();
        if (run.closed || jobs[id].status != Status.None) revert InvalidState();
        if (id == 0 || quote == 0 || amount == 0 || policy != run.policy || deadline <= block.timestamp) revert InvalidTerms();
        if (amount > run.available) revert BudgetExceeded();
        ProviderRegistry.Provider memory provider = registry.getProvider(providerId);
        if (!provider.active || provider.account == run.evaluator || provider.account == run.agent || provider.account == run.owner) {
            revert InvalidTerms();
        }
        run.available -= amount;
        run.reserved += amount;
        jobs[id] = Job(runId, provider.account, amount, deadline, Status.Funded, quote, 0, 0);
        emit JobFunded(id, runId, provider.account, amount, quote);
    }

    function submitWork(bytes32 id, bytes32 dataset) external {
        Job storage job = jobs[id];
        if (msg.sender != job.provider) revert Unauthorized();
        if (job.status != Status.Funded || block.timestamp >= job.deadline) revert InvalidState();
        if (dataset == 0) revert InvalidTerms();
        job.dataset = dataset;
        job.status = Status.Submitted;
        emit WorkSubmitted(id, dataset);
    }

    function settle(bytes32 id, bool accept, bytes32 evaluation) external {
        Job storage job = jobs[id];
        Run storage run = runs[job.runId];
        if (msg.sender != run.evaluator) revert Unauthorized();
        if (job.status != Status.Submitted || block.timestamp >= job.deadline) revert InvalidState();
        if (evaluation == 0) revert InvalidTerms();
        job.status = accept ? Status.Completed : Status.Rejected;
        job.evaluation = evaluation;
        run.reserved -= job.amount;
        if (accept) {
            run.spent += job.amount;
            if (!token.transfer(job.provider, job.amount)) revert TransferFailed();
        } else {
            run.available += job.amount;
        }
        emit JobSettled(id, job.status, evaluation);
    }

    function expireJob(bytes32 id) external {
        Job storage job = jobs[id];
        if (block.timestamp < job.deadline || (job.status != Status.Funded && job.status != Status.Submitted)) {
            revert InvalidState();
        }
        Run storage run = runs[job.runId];
        job.status = Status.Expired;
        run.reserved -= job.amount;
        run.available += job.amount;
        emit JobSettled(id, Status.Expired, 0);
    }

    function closeRun(bytes32 id) external {
        Run storage run = runs[id];
        if (msg.sender != run.owner) revert Unauthorized();
        if (run.closed || run.reserved != 0) revert InvalidState();
        uint256 amount = run.available;
        run.closed = true;
        run.available = 0;
        if (amount != 0 && !token.transfer(run.owner, amount)) revert TransferFailed();
        emit RunClosed(id, amount);
    }

    function getRun(bytes32 id) external view returns (Run memory) {
        return runs[id];
    }

    function getJob(bytes32 id) external view returns (Job memory) {
        return jobs[id];
    }
}
