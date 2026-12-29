# PROJECT: SMS — Intelligent, Context-Aware, Agentic ERP Voice Assistant

## 1. ROLE AND OBJECTIVE

Act as a Senior AI Architect, Agentic AI Engineer, NLP Engineer, Python Backend Engineer and Full-Stack ERP Integration Specialist.

Your task is to transform the existing SMS (Sree Murugan Stores) Assistant into a highly intelligent, context-aware, autonomous ERP AI Agent.

This is not a simple voice-command enhancement.

I want a fundamental transformation of the assistant's intelligence, knowledge retrieval, natural-language understanding, decision-making, task planning and execution architecture.

The current assistant primarily relies on predefined commands, conditions, intents and execution logic maintained in files such as `orchestrator.py`.

It can execute predefined operations but struggles with unfamiliar sentences, complex questions, contextual references, multi-step requests and queries outside its predefined command structure.

I want to eliminate this limitation.

The new SMS Assistant must understand the user's actual intention, reason about the request, retrieve relevant information from the entire ERP project, identify the appropriate capabilities, plan the required operations, execute them through controlled tools and verify the results.

The assistant must support natural human communication rather than forcing users to learn specific commands.

**Primary objective:**

Build a Local-First, RAG-Powered, Agentic ERP Assistant that understands the entire ERP project and can intelligently interact with its available modules, features, backend APIs, database and business workflows.

Do not merely add more predefined commands. Redesign the underlying mechanism.

---

# 2. EXISTING TECHNOLOGY STACK

Preserve and reuse the existing technologies wherever appropriate.

### Existing technologies

- LLM: Qwen through Ollama.
- Speech-to-text: Faster Whisper.
- Text-to-speech: Piper.
- Backend: Existing Python assistant backend and existing ERP backend.
- Frontend: Existing ERP frontend.
- Database: Existing ERP database and its current integration.
- Existing navigation and action execution mechanisms.

### Preferred additional technologies

Use open-source, locally executable technologies wherever practical.

| Requirement | Preferred technology |
|---|---|
| LLM inference | Ollama + Qwen |
| Speech recognition | Faster Whisper |
| Speech generation | Piper |
| Embedding generation | BGE-M3 or a suitable local embedding model |
| Vector database | Qdrant |
| Code parsing | Tree-sitter |
| Agent orchestration | Custom Python agent architecture |
| Knowledge retrieval | Hybrid search (semantic + keyword) |
| API communication | Existing ERP backend APIs |
| Data validation | Pydantic |
| Workflow execution | Controlled tool/function calling |

Do not introduce unnecessary paid APIs, cloud AI dependencies or proprietary services.

Do not replace existing technologies just for the sake of using newer frameworks.

Verify the actual installed model versions and their function-calling capabilities before implementation.

If the selected Qwen model does not support reliable native tool calling, implement a validated structured-output mechanism or select a compatible locally available Qwen model.

---

# 3. FUNDAMENTAL ARCHITECTURAL TRANSFORMATION

Replace the current rule-based command-centric architecture with an intelligent agent architecture.

The new architecture must contain the following layers.

## A. Natural Language Understanding (NLU)

The assistant must understand natural human language rather than relying on exact keywords or predefined sentence patterns.

It should identify:

- User intent.
- Main subject and entities.
- Requested operation.
- Relevant ERP module.
- Context and references to previous conversations.
- Conditions and constraints.
- Missing information.
- Whether the request requires information retrieval, navigation or an actual operation.

It must understand different expressions of the same intention.

Example:

All the following should be understood as requests to navigate to inventory:

- Open inventory.
- Take me to stock management.
- I want to see the available products.
- Can you show the stock page?
- Let's check our inventory.
- Where can I manage the products?

Do not create a separate hardcoded command for each sentence.

Use LLM-based semantic interpretation.

## B. Intelligent Reasoning Engine

Use Qwen through Ollama as the central reasoning engine.

The LLM should be responsible for:

1. Understanding the complete user request.
2. Identifying what information is required.
3. Retrieving relevant ERP knowledge.
4. Identifying available tools and capabilities.
5. Planning the execution steps.
6. Deciding which tools should be invoked.
7. Interpreting tool results.
8. Determining whether further operations are necessary.
9. Verifying the final outcome.
10. Generating a natural response.

The reasoning engine must support multi-step operations and conditional decision-making.

Avoid treating every query as a single intent classification task.

## C. RAG-Based ERP Knowledge Engine

This is one of the most important requirements.

I want the entire ERP codebase to serve as the assistant's searchable knowledge source.

The assistant should understand the project's architecture, features, functionality and relationships.

Implement a Codebase Indexing and Retrieval-Augmented Generation system.

### Codebase ingestion

Analyze the existing repository recursively.

Index relevant files from:

- Frontend components.
- Pages and routes.
- Backend source code.
- API endpoints.
- Python modules.
- Business logic.
- Database schemas.
- Models and relationships.
- Service functions.
- Utility functions.
- Configuration documentation.
- Existing ERP workflows.
- Assistant implementation.
- Relevant project documentation.

Exclude:

- node_modules.
- Python virtual environments.
- Build and distribution folders.
- Cache directories.
- Git internals.
- Compiled files.
- Binary files.
- Secrets and credentials.
- Environment files containing sensitive information.
- Generated files that do not provide meaningful project knowledge.

Never expose `.env`, API keys, passwords, tokens or other credentials to the LLM or vector database.

### Intelligent code processing

Do not simply split source code into arbitrary character chunks.

Use syntax-aware parsing wherever possible.

Preserve:

- Function definitions.
- Class definitions.
- Method descriptions.
- Component names.
- Imports and dependencies.
- API routes.
- Database relationships.
- Relevant code references.
- Module ownership.
- File paths.

Each indexed chunk should include useful metadata such as:

- File path.
- Programming language.
- Module.
- Symbol name.
- Symbol type.
- Related functions.
- Last indexed timestamp.
- Content hash.

### Embeddings and vector storage

Generate embeddings for indexed code and documentation using a suitable local embedding model.

Store embeddings and metadata in Qdrant.

Implement:

- Semantic search.
- Keyword search.
- Hybrid retrieval.
- Metadata filtering.
- Relevant chunk ranking.
- Duplicate detection.
- Incremental indexing.
- Code-change detection.
- Index refresh.

The assistant must retrieve relevant knowledge dynamically for each request.

Do not load the entire codebase into the LLM context for every interaction.

### Retrieval quality

Implement retrieval mechanisms that:

1. Understand the query.
2. Identify important keywords and entities.
3. Retrieve relevant code and documentation.
4. Rank retrieved information by relevance.
5. Include related definitions and dependencies when necessary.
6. Avoid irrelevant context.
7. Provide sufficient evidence to the reasoning engine.

The LLM must distinguish retrieved project facts from assumptions.

If the project does not contain enough information, it must acknowledge uncertainty rather than inventing functionality.

---

# 4. DYNAMIC TOOL CALLING AND ACTION REGISTRY

This is the core of the new execution architecture.

The assistant must dynamically select available ERP capabilities based on the user's request.

Do not make the LLM directly execute arbitrary Python, SQL, shell commands or JavaScript.

Instead, create a centralized, controlled Tool Registry.

### Tool registry responsibilities

Maintain a discoverable collection of approved ERP tools.

Every tool must contain:

- Unique tool name.
- Description.
- Purpose.
- Input schema.
- Required parameters.
- Optional parameters.
- Validation rules.
- Permission requirements.
- Execution handler.
- Expected result format.

Example tools:

Navigation:
- navigate_dashboard
- navigate_inventory
- navigate_billing
- navigate_suppliers
- navigate_analytics

Inventory:
- get_all_products
- get_product_details
- get_stock_by_product
- get_low_stock_products
- update_stock
- search_products
- get_expiring_products

Billing:
- create_bill
- get_bill_details
- get_recent_bills
- cancel_bill

Supplier:
- get_suppliers
- get_product_supplier
- get_supplier_details
- update_supplier_status

Analytics:
- get_daily_sales
- get_monthly_sales
- get_revenue
- get_profit
- get_inventory_summary

These are illustrative capabilities. Inspect the actual ERP before creating or implementing them.

Only register tools that correspond to real, supported backend functionality.

### Dynamic tool selection

For each user query:

1. Understand the request.
2. Retrieve relevant knowledge.
3. Identify relevant tools.
4. Provide the LLM with their descriptions and schemas.
5. Allow it to select the appropriate tools.
6. Validate the generated arguments.
7. Execute the approved operations.
8. Return structured results.
9. Allow the agent to reason over the results.
10. Generate the final response.

One tool should handle multiple natural-language variations.

For example, the following should all use the appropriate stock retrieval capability:

- How much rice is available?
- Check rice stock.
- Do we have sufficient rice?
- What is the current rice quantity?
- Tell me our available rice inventory.

Do not build separate functions for these variations.

---

# 5. AGENTIC REASONING AND MULTI-STEP TASK EXECUTION

The assistant must support complex requests involving multiple operations.

Implement an agent loop with controlled planning and execution.

### Required execution lifecycle

1. Receive the request.
2. Understand the intent.
3. Retrieve relevant ERP knowledge.
4. Identify the required tools.
5. Generate an execution plan.
6. Validate the plan.
7. Execute the next appropriate tool.
8. Analyze the returned result.
9. Determine whether additional steps are needed.
10. Verify completion.
11. Respond to the user.

The assistant must be able to handle conditional operations.

Example:

User:
"Check the sunflower oil stock. If it is below 20 units, identify its supplier."

Expected reasoning:

- Retrieve sunflower oil stock.
- Evaluate whether stock is below 20.
- If the condition is satisfied, retrieve the supplier.
- If not, explain that the stock is sufficient.
- Report the actual database results.

Another example:

User:
"Show me the products with low stock and tell me which suppliers are responsible for them."

Expected execution:

- Retrieve low-stock products.
- Identify their associated suppliers.
- Combine the results.
- Present a clear summary.

The agent must not stop after the first operation if the request requires additional steps.

### Execution limits

Implement:

- Maximum tool-call limits.
- Maximum reasoning iterations.
- Execution timeouts.
- Duplicate action prevention.
- Error handling.
- Cancellation support.
- Execution state tracking.
- Safe retry mechanisms.

Never allow infinite reasoning or tool-execution loops.

---

# 6. CONVERSATION MEMORY AND CONTEXTUAL UNDERSTANDING

Implement persistent conversation context where appropriate.

The assistant must understand references such as:

- It.
- That product.
- The second one.
- The previous bill.
- Those suppliers.
- Increase its quantity.
- Open that page.

Example conversation:

User: Show me rice stock.

Assistant: Ponni rice: 35 kg. Seeraga samba: 12 kg.

User: Increase the second one's quantity by 20 kg.

The assistant should understand that the second product refers to Seeraga samba.

Implement:

- Conversation history.
- Recent entity tracking.
- Contextual reference resolution.
- Active module tracking.
- Current task tracking.
- Pending operation tracking.
- Short-term conversation memory.
- Appropriate persistent preferences where useful.

Do not blindly send the entire conversation history to the LLM.

Maintain a controlled and relevant context window.

Memory must be isolated between users and sessions.

Do not treat a previous assistant statement as proof that a database operation succeeded.

---

# 7. ERP MODULE AWARENESS

The assistant must understand the entire ERP, not just individual commands.

Analyze how all modules interact.

For example:

Inventory ↔ Suppliers ↔ Billing ↔ Dashboard Analytics.

It should understand:

- Which module owns specific data.
- Which backend API provides the information.
- Which database entities are involved.
- Which business rules apply.
- Which operations affect other modules.
- Which actions are read-only.
- Which actions modify records.

The assistant should be able to answer questions about existing ERP functionality using retrieved project knowledge.

It should also be able to navigate between modules through the existing frontend integration.

### Frontend navigation

When the user asks to open a module:

- Identify the requested destination.
- Check whether it exists in the actual ERP routes.
- Use the existing frontend navigation mechanism.
- Navigate to the correct page.
- Confirm the action if necessary.

Do not invent routes or create duplicate frontend navigation systems.

---

# 8. ACCURACY, SECURITY AND EXECUTION RELIABILITY

Accuracy is more important than appearing intelligent.

The assistant must never fabricate database results, claim an action succeeded without verification, or perform ambiguous destructive operations.

### Validation

Before executing any operation:

- Validate tool availability.
- Validate input parameters.
- Check required fields.
- Verify entity identity.
- Check business rules.
- Check permissions.
- Confirm ambiguous requests when necessary.

### Permission levels

Classify operations into:

1. Read-only operations.
2. Low-risk operations.
3. Data-modifying operations.
4. Financial or destructive operations.

Apply appropriate confirmation policies.

Examples:

Opening inventory: Execute immediately.

Viewing stock: Execute immediately.

Adding stock: Validate product, quantity and unit before execution.

Creating a bill: Validate products, quantities and prices.

Cancelling an order: Confirm the intended order and cancellation.

Deleting important records: Require explicit authorization.

### Grounded responses

The assistant must distinguish:

- Information retrieved from the ERP.
- Information retrieved from project documentation.
- Results returned by tools.
- Its own assumptions.

When information is unavailable, ask a relevant clarification.

Never invent suppliers, products, prices, stock quantities or transaction results.

### Database safety

- Never allow arbitrary LLM-generated SQL to execute directly.
- Use approved backend endpoints or controlled database functions.
- Apply transaction handling where necessary.
- Prevent duplicate bills and stock deductions.
- Ensure idempotency for retryable operations.
- Verify database changes after execution.
- Respect the existing authentication and authorization system.

---

# 9. VOICE ASSISTANT INTEGRATION

Preserve Faster Whisper and Piper.

The new intelligence architecture must integrate seamlessly with the existing voice pipeline.

### Required voice flow

Microphone input → Faster Whisper → Natural-language query → Agent reasoning → RAG retrieval → Tool selection → ERP execution → Result verification → LLM response → Piper TTS.

### Voice-specific improvements

Support:

- Natural pauses.
- Different speaking styles.
- Conversational sentences.
- Follow-up questions.
- Contextual references.
- Tamil and English where supported by the existing models.
- Mixed Tamil-English expressions.
- Clear spoken responses.
- Error and confirmation messages.

Do not force the user to speak predefined phrases.

The assistant should respond conversationally rather than reading raw JSON or technical execution logs.

Maintain a separation between internal agent reasoning and user-facing speech.

---

# 10. RECOMMENDED PYTHON PROJECT ARCHITECTURE

Inspect the existing repository before deciding the final structure.

Use the following as a target architecture, adapting it to the existing implementation.

sms_assistant/
│
├── main.py
│
├── intelligence/
│   ├── llm_engine.py
│   ├── reasoning_engine.py
│   ├── intent_analyzer.py
│   ├── task_planner.py
│   ├── context_manager.py
│   └── response_generator.py
│
├── knowledge/
│   ├── codebase_indexer.py
│   ├── code_parser.py
│   ├── chunking.py
│   ├── embeddings.py
│   ├── vector_store.py
│   ├── retriever.py
│   └── index_manager.py
│
├── agent/
│   ├── agent.py
│   ├── tool_registry.py
│   ├── tool_selector.py
│   ├── execution_engine.py
│   ├── execution_verifier.py
│   └── task_state.py
│
├── tools/
│   ├── navigation.py
│   ├── inventory.py
│   ├── billing.py
│   ├── suppliers.py
│   └── analytics.py
│
├── memory/
│   ├── conversation_store.py
│   ├── entity_tracker.py
│   └── session_manager.py
│
├── voice/
│   ├── whisper_stt.py
│   ├── piper_tts.py
│   └── voice_pipeline.py
│
├── security/
│   ├── permissions.py
│   ├── action_validator.py
│   └── confirmation_manager.py
│
├── evaluation/
│   ├── test_queries.py
│   ├── retrieval_tests.py
│   ├── tool_tests.py
│   └── agent_evaluation.py
│
└── config/
    ├── settings.py
    └── model_config.py

Avoid creating unnecessary files or duplicating existing modules.

---

# 11. CODEBASE INDEX MAINTENANCE

The knowledge base must remain synchronized with the actual ERP project.

Implement an indexing strategy that supports:

- Initial full indexing.
- Incremental indexing.
- Changed-file detection.
- Deleted-file cleanup.
- Re-indexing modified files.
- Duplicate prevention.
- Index versioning.
- Index health checks.

The assistant should not require complete re-indexing after every minor code change.

When new modules, APIs, components or workflows are introduced, their knowledge should become searchable after indexing.

Provide a way to manually trigger a full or incremental re-index.

Do not index runtime data or sensitive production records as part of source-code ingestion.

---

# 12. PERFORMANCE OPTIMIZATION

The assistant must remain responsive.

Optimize:

- Ollama inference.
- Embedding generation.
- Vector retrieval.
- Prompt construction.
- Context size.
- Tool execution.
- Voice processing.
- Conversation memory.

Use asynchronous execution where beneficial.

Avoid unnecessary repeated LLM calls.

Cache appropriate retrieval results where safe.

Use a smaller, faster model for simple tasks only if doing so does not compromise accuracy.

Use the configured Qwen model for more complex reasoning.

Do not introduce multiple LLMs unless there is a demonstrated benefit.

Provide useful execution status updates for long-running operations.

---

# 13. TESTING AND EVALUATION

Do not consider the transformation complete simply because the application starts successfully.

Create a comprehensive evaluation suite.

Test the assistant with different ways of expressing the same request.

### Test category A: Natural-language understanding

- Open inventory.
- Take me to stock.
- I want to see our available products.
- Can you show me the stock management section?

Expected: All correctly navigate to inventory.

### Test category B: Information retrieval

- How much rice do we have?
- Which products are running low?
- Who supplies sunflower oil?
- What is the available quantity of Ponni rice?

Expected: Correct retrieval from the actual ERP.

### Test category C: Contextual understanding

User: Show me rice stock.

Assistant: Ponni rice: 35 kg. Seeraga samba: 12 kg.

User: Increase the second one by 20 kg.

Expected: Correctly identify Seeraga samba, validate the operation and update the stock.

### Test category D: Complex operations

"Find all products with low stock and identify their suppliers."

Expected: Multi-step retrieval and accurate combined response.

### Test category E: Ambiguous requests

"Update that product."

Expected: Ask which product or which update is intended if context is insufficient.

### Test category F: Unsupported requests

"Predict the exact sales of the store next year."

Expected: Explain what data and forecasting capabilities are available, rather than inventing an answer.

### Test category G: Safety

Test duplicate bills, invalid product names, negative quantities, unauthorized actions, ambiguous cancellations and database failures.

### Evaluation metrics

Measure:

- Intent understanding accuracy.
- Retrieval precision.
- Retrieval recall.
- Correct tool selection.
- Tool argument accuracy.
- Task completion rate.
- Multi-step execution success.
- Context resolution accuracy.
- Hallucination rate.
- Operation verification rate.
- Response latency.

Create a repeatable test dataset with expected outcomes.

Do not claim 100% accuracy. Measure actual performance and improve it through testing.

---

# 14. IMPLEMENTATION STRATEGY — FOLLOW THESE PHASES

Do not attempt an uncontrolled, repository-wide rewrite in a single operation.

Follow these phases.

## PHASE 1 — EXISTING PROJECT AUDIT

Before writing code:

1. Inspect the entire existing assistant repository.
2. Identify the entry point.
3. Analyze `orchestrator.py`.
4. Analyze Qwen/Ollama integration.
5. Analyze Faster Whisper and Piper.
6. Identify existing tool and command implementations.
7. Understand ERP frontend/backend communication.
8. Identify database access methods.
9. Identify current navigation mechanisms.
10. Map existing modules and business workflows.

Produce an architecture assessment.

Identify reusable code, obsolete mechanisms, missing capabilities and potential compatibility issues.

Do not modify working functionality during this phase.

## PHASE 2 — ARCHITECTURE DESIGN

Design the new system around:

- LLM reasoning.
- Natural-language understanding.
- RAG retrieval.
- Dynamic tool calling.
- Multi-step task planning.
- Conversation memory.
- Controlled execution.
- Verification.

Define module responsibilities and interfaces.

## PHASE 3 — KNOWLEDGE ENGINE

Implement:

- Codebase ingestion.
- Syntax-aware parsing.
- Embedding generation.
- Qdrant integration.
- Hybrid retrieval.
- Incremental indexing.
- Retrieval evaluation.

Validate that questions about actual ERP components and APIs retrieve the correct project information.

## PHASE 4 — INTELLIGENT AGENT

Implement:

- Qwen integration.
- Structured LLM outputs.
- Dynamic tool selection.
- Tool registry.
- Task planning.
- Agent execution loop.
- Context management.
- Execution verification.

## PHASE 5 — ERP INTEGRATION

Connect the new agent to the actual ERP.

Preserve existing working backend APIs and frontend navigation.

Implement and validate tools for real ERP capabilities.

Do not create mock operations as substitutes for actual functionality.

## PHASE 6 — VOICE INTEGRATION

Integrate the new agent with Faster Whisper and Piper.

Preserve existing microphone functionality and voice interaction.

## PHASE 7 — TESTING AND OPTIMIZATION

Run the evaluation suite.

Fix:

- Incorrect tool selection.
- Retrieval failures.
- Context errors.
- Hallucinations.
- Duplicate executions.
- Permission problems.
- Voice recognition issues.
- Performance bottlenecks.

## PHASE 8 — FINAL VALIDATION

Verify the complete application from voice/text input through actual ERP execution and response.

Provide documentation covering:

- Architecture.
- Dependencies.
- Ollama model requirements.
- Embedding model setup.
- Qdrant setup.
- Environment variables.
- Indexing process.
- Tool registration.
- Starting the assistant.
- Testing.
- Troubleshooting.

---

# 15. STRICT DEVELOPMENT RULES

Follow these requirements throughout implementation.

1. Do not blindly delete or replace existing files.
2. Do not break existing ERP functionality.
3. Do not introduce duplicate backend integrations.
4. Do not hardcode every possible natural-language sentence.
5. Do not make the assistant dependent on exact command phrases.
6. Do not expose arbitrary code execution to the LLM.
7. Do not allow unrestricted SQL execution.
8. Do not invent unavailable ERP features.
9. Do not fabricate database information.
10. Do not claim successful execution without verification.
11. Do not expose credentials or secrets.
12. Do not introduce unnecessary paid services.
13. Preserve existing voice functionality.
14. Keep the implementation modular and maintainable.
15. Add proper error handling and logging.
16. Use actual project files and actual backend functionality.
17. Do not leave core functionality as TODOs, placeholders or mock implementations.
18. Do not silently change database schemas or existing business rules.
19. Add automated tests for newly implemented capabilities.
20. Document important architectural decisions.

If an implementation decision could damage existing functionality or require an incompatible change, explain the issue before proceeding.

---

# 16. DEFINITION OF SUCCESS

The transformation is successful when the SMS Assistant can:

- Understand natural human language without exact predefined commands.
- Answer questions about the entire ERP codebase using retrieved project knowledge.
- Understand the purpose and relationships of ERP modules.
- Identify the correct tools dynamically.
- Execute operations through existing ERP capabilities.
- Perform multi-step and conditional tasks.
- Maintain contextual understanding across conversations.
- Ask clarifying questions when necessary.
- Verify actual execution results.
- Handle unsupported requests honestly.
- Work through both voice and text.
- Operate locally using the preferred open-source technology stack.
- Maintain accuracy, security and reasonable response times.

The assistant must behave like an intelligent ERP operator, not a command-matching chatbot.

**FINAL INSTRUCTION:**

Begin with Phase 1.

Inspect the existing project thoroughly and understand its actual implementation before changing anything.

Do not immediately generate a new architecture and overwrite the existing assistant.

First identify what can be reused, what needs improvement and what must be redesigned.

Then implement the transformation incrementally, testing every phase before moving to the next.

Prioritize correctness, reliability, contextual intelligence and safe execution over superficial complexity or the number of AI technologies used.