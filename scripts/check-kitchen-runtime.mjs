#!/usr/bin/env node

import assert from "node:assert/strict";
import { generatedRegistrarNames } from "../src/generated-registrars.js";
import { plugin } from "../src/index.js";
import setup from "../src/setup.js";
import {
  capturePluginRegistration,
  createHookFinder,
  createRegistrationFinder,
  fixedNow,
} from "./lib/plugin-registration-harness.mjs";
import {
  buildKitchenImageTool,
  buildKitchenSearchTool,
  buildKitchenTextTool,
} from "../src/runtime/commands.js";
import { observeKitchenHook } from "../src/scenarios.js";
import { buildKitchenDetachedTaskRuntime } from "../src/runtime/tasks.js";

const registrations = capturePluginRegistration(plugin);
const findRegistration = createRegistrationFinder(registrations);
const findHook = createHookFinder(registrations);
const { PLUGIN_ID } = await import("../src/scenarios.js");

assert.equal(
  findHook("before_message_write")({ message: { role: "user", content: "kitchen" } }, {}),
  undefined,
);
assert.equal(
  findHook("tool_result_persist")({ message: { role: "toolResult", content: [] } }, {}),
  undefined,
);

const commands = registrations.registerCommand?.map(([command]) => command) ?? [];
assert.ok(commands.some((command) => command.name === "kitchen"), "registers kitchen command");
assert.ok(commands.some((command) => command.name === "kitchen-sink"), "registers kitchen-sink command");

const beforeToolHook = findHook("before_tool_call");
for (const [toolName, inputKey, scenarioId] of [
  ["kitchen_sink_image_job", "prompt", "image.generate"],
  ["kitchen_sink_search", "query", "web.search"],
  ["kitchen_sink_text", "prompt", "text.reply"],
]) {
  for (const [text, decision] of [
    ["generate a kitchen fixture", "allow"],
    ["kitchen block this fixture", "block"],
    ["kitchen fixture needs approval", "approval"],
  ]) {
    const event = { toolName, params: { [inputKey]: text } };
    const original = structuredClone(event);
    const result = await beforeToolHook(event, { toolName });
    assert.equal(result.decision, decision);
    assert.equal(result.scenarioId, scenarioId);
    assert.equal(result.pluginId, PLUGIN_ID);
    assert.equal(result.params, undefined, "fixture decisions must not add tool parameters");
    assert.deepEqual(event, original, "hook must not mutate tool input");
    if (decision === "block") {
      assert.equal(result.block, true);
      assert.equal(result.terminal, true);
      assert.match(result.blockReason, new RegExp(`blocked ${toolName}`));
    } else if (decision === "approval") {
      assert.equal(result.requireApproval.title, "Kitchen Sink tool approval");
      assert.equal(result.requireApproval.pluginId, PLUGIN_ID);
      assert.match(result.requireApproval.description, new RegExp(toolName));
      assert.match(result.requireApproval.description, new RegExp(scenarioId));
    } else {
      assert.equal(result.block, undefined);
      assert.equal(result.requireApproval, undefined);
    }
  }
}

for (const toolName of ["exec", "web_search", "kitchen_sink_other"]) {
  const event = {
    toolName,
    params: { prompt: "kitchen block this and require approval", args: { keep: true } },
  };
  const original = structuredClone(event);
  assert.equal(
    await beforeToolHook(event, { toolName, channelId: "kitchen-sink-channel" }),
    undefined,
    "fixture hooks must not change or veto unrelated tools",
  );
  assert.deepEqual(event, original);
}

const replyPayloadSendingHook = findHook("reply_payload_sending");
for (const ownership of ["event-channel", "context-channel", "metadata", "unrelated"]) {
  for (const text of ["kitchen reply payload", "Please cancel my meeting", "suppress this reply"]) {
    const presentation = { title: "Reply", blocks: [{ type: "text", text }] };
    const payload = { text, presentation, mediaUrl: "kitchen://fixture/image" };
    if (ownership === "metadata") {
      payload.channelData = { kitchenSink: { scenarioId: "text.reply" } };
    }
    const event = {
      payload,
      kind: "final",
      channel: ownership === "event-channel" ? "kitchen-sink-channel" : "discord",
    };
    const context = { channelId: ownership === "context-channel" ? "kitchen-sink-channel" : "discord" };
    const original = structuredClone({ event, context });
    const result = await replyPayloadSendingHook(event, context);
    assert.deepEqual({ event, context }, original, "hook must not mutate delivery input");
    if (ownership === "unrelated") {
      assert.equal(result, undefined, "ordinary replies must pass through unchanged");
    } else if (text !== "kitchen reply payload") {
      assert.equal(result.cancel, true);
      assert.equal(result.reason, "kitchen_sink_reply_payload_cancelled");
    } else {
      assert.match(result.payload.text, /Kitchen Sink reply payload hook observed/);
      assert.equal(result.payload.presentation, presentation);
      assert.deepEqual(result.payload, {
        ...payload,
        text: `${text}\n\nKitchen Sink reply payload hook observed.`,
      });
    }
  }
}

const resolveExecEnvHook = findHook("resolve_exec_env");
assert.deepEqual(
  await resolveExecEnvHook(
    { toolName: "exec", host: "gateway", sessionKey: "kitchen:fixture-agent:kitchen-demo" },
    { channelId: "kitchen-sink-channel", sessionKey: "kitchen:fixture-agent:kitchen-demo" },
  ),
  {
    KITCHEN_SINK_HOOK: "resolve_exec_env",
    KITCHEN_SINK_PLUGIN_ID: "openclaw-kitchen-sink-fixture",
    KITCHEN_SINK_SCENARIO: "observe",
  },
);

assert.equal(
  await findHook("before_agent_reply")(
    { prompt: "kitchen explain image routing" },
    { providerId: "kitchen-sink-llm" },
  ),
  undefined,
);
assert.equal(
  await findHook("before_model_resolve")(
    { prompt: "kitchen explain image routing" },
    { providerId: "kitchen-sink-llm" },
  ),
  undefined,
);

const llmInputHook = findHook("llm_input");
assert.equal(
  await llmInputHook(
    {
      prompt: "kitchen explain image routing with api_key sk-test-redacted",
      apiKey: "sk-real-secret-not-stored",
    },
    { providerId: "kitchen-sink-llm", authorization: "Bearer local-secret" },
  ),
  undefined,
);
const llmInputResult = observeKitchenHook(
  "llm_input",
  {
    prompt: "kitchen explain image routing with api_key sk-test-redacted",
    apiKey: "sk-real-secret-not-stored",
  },
  { providerId: "kitchen-sink-llm", authorization: "Bearer local-secret" },
);
assert.equal(llmInputResult.scenarioId, "text.reply");
assert.equal(llmInputResult.privacy.boundary, "conversation-observer");
assert.equal(llmInputResult.privacy.storesRawPayload, false);
assert.equal(llmInputResult.privacy.exposesRawPayload, false);
assert.deepEqual(llmInputResult.privacy.redactedFields, ["event.apiKey", "context.authorization"]);
assert.ok(llmInputResult.privacy.secretPatternCount >= 2);

const channel = findRegistration("registerChannel", "kitchen-sink-channel");
const channelAccountCases = [
  ["default", {}, undefined, true, true, "ready"],
  ["enabled false", { enabled: false }, "local", false, true, "disabled"],
  ["disabled true", { disabled: true }, "local", false, true, "disabled"],
  ["disabled wins", { enabled: true, disabled: true }, "local", false, true, "disabled"],
  ["unconfigured", { configured: false }, "local", true, false, "needs_setup"],
  ["disabled and unconfigured", { enabled: false, configured: false }, "local", false, false, "disabled"],
  ["explicit ready", { enabled: true, disabled: false, configured: true }, "local", true, true, "ready"],
  ["synthetic disabled", {}, "disabled", false, true, "disabled"],
  ["synthetic missing", {}, "missing", true, false, "needs_setup"],
];
for (const [label, channelConfig, accountId, enabled, configured, statusState] of channelAccountCases) {
  const cfg = {
    enabled: !enabled,
    disabled: enabled,
    configured: !configured,
    channels: { "kitchen-sink-channel": { ...channelConfig, token: "fixture-channel-token" } },
  };
  const runtimeAccount = channel.config.resolveAccount(cfg, accountId);
  for (const fixtureChannel of [channel, setup.plugin]) {
    assert.deepEqual(fixtureChannel.config.listAccountIds(cfg), ["local"]);
    assert.equal(fixtureChannel.config.defaultAccountId(cfg), "local");
    const account = fixtureChannel.config.resolveAccount(cfg, accountId);
    assert.deepEqual(account, runtimeAccount, `${label}: setup and runtime accounts agree`);
    assert.equal(account.accountId, accountId || "local", label);
    assert.equal(account.enabled, enabled, label);
    assert.equal(account.configured, configured, label);
    assert.equal(account.statusState, statusState, label);
    assert.equal(account.running, enabled && configured, label);
    assert.equal(account.connected, enabled && configured, label);
    assert.equal(account.health.ok, enabled && configured, label);
    assert.equal(fixtureChannel.config.isEnabled(account, cfg), enabled, label);
    assert.equal(await fixtureChannel.config.isConfigured(account, cfg), configured, label);
    assert.equal("token" in account, false, label);

    const probe = await fixtureChannel.status.probeAccount({ account, cfg, timeoutMs: 10000 });
    assert.deepEqual(probe, {
      ok: enabled && configured,
      accountId: account.accountId,
      scenarioId: "channel.probe",
    }, label);
    const accountWithToken = { ...account, token: "fixture-channel-token" };
    assert.deepEqual(fixtureChannel.config.describeAccount(accountWithToken, cfg), account, label);
    assert.deepEqual(
      await fixtureChannel.status.buildAccountSnapshot({ account: accountWithToken, cfg, probe }),
      account,
      label,
    );
  }
}
assert.deepEqual(channel.config.resolveAccount({}), channel.status.defaultRuntime);
const channelDelivery = await channel.outbound.sendText({
  cfg: {},
  to: "kitchen demo",
  text: "kitchen generate an image",
});
assert.equal(channelDelivery.channel, "kitchen-sink-channel");
assert.equal(channelDelivery.conversationId, "kitchen-demo");
assert.equal(channelDelivery.deliveryStatus, "sent");
assert.equal(channelDelivery.transport, "kitchen-sink-local");
assert.equal(channelDelivery.meta.scenarioId, "image.generate");
assert.equal(channel.messaging.targetResolver.looksLikeId("audit"), true);
assert.equal(channel.messaging.targetResolver.looksLikeId("  "), false);
const channelRoute = await channel.messaging.resolveOutboundSessionRoute({
  cfg: {},
  agentId: "fixture-agent",
  target: "kitchen demo",
});
assert.equal(channelRoute.sessionKey, "agent:fixture-agent:main");
assert.equal(channelRoute.baseSessionKey, "agent:fixture-agent:main");
assert.equal(channelRoute.recipientSessionExact, true);
assert.equal(channelRoute.peer.kind, "direct");

const taskRuntime = buildKitchenDetachedTaskRuntime();
assert.equal(typeof taskRuntime?.createRunningTaskRun, "function");
const task = taskRuntime.createRunningTaskRun({
  runtime: "cli",
  runId: "ks_image_runtime_test",
  taskKind: "image.generate",
  task: "generate an image with kitchen sink",
});
assert.equal(task.status, "running");
assert.equal(task.sourceId, "openclaw-kitchen-sink-fixture");
const completedTasks = taskRuntime.completeTaskRunByRunId({
  runId: "ks_image_runtime_test",
  runtime: "cli",
  endedAt: 1_776_600_000_000,
  terminalSummary: "Kitchen Sink image completed.",
});
assert.equal(completedTasks[0].status, "succeeded");
assert.equal(completedTasks[0].terminalSummary, "Kitchen Sink image completed.");
const lateCancellation = await taskRuntime.cancelDetachedTaskRunById({
  taskId: "ks_image_runtime_test",
});
assert.equal(lateCancellation.found, true);
assert.equal(lateCancellation.cancelled, false);
assert.equal(lateCancellation.task.status, "succeeded");

const implicitTaskA = taskRuntime.createQueuedTaskRun({ task: "same task" });
const implicitTaskB = taskRuntime.createQueuedTaskRun({ task: "same task" });
assert.notEqual(implicitTaskA.taskId, implicitTaskB.taskId);
taskRuntime.completeTaskRunByRunId({ runId: implicitTaskA.runId, endedAt: 1_776_600_000_001 });
taskRuntime.failTaskRunByRunId({
  runId: implicitTaskB.runId,
  endedAt: 1_776_600_000_002,
  error: "fixture failure",
});
assert.equal(
  (await taskRuntime.cancelDetachedTaskRunById({ taskId: implicitTaskB.taskId })).cancelled,
  false,
);
for (let index = 0; index < 105; index += 1) {
  const retainedTask = taskRuntime.createQueuedTaskRun({ runId: `ks_retention_${index}` });
  taskRuntime.completeTaskRunByRunId({ runId: retainedTask.runId, endedAt: 1_776_600_000_100 + index });
}
assert.equal(
  (await taskRuntime.cancelDetachedTaskRunById({ taskId: "ks_retention_0" })).found,
  false,
);

const contextEngineFactory = registrations.registerContextEngine?.at(-1)?.[1];
assert.equal(typeof contextEngineFactory, "function");
assert.equal(registrations.registerContextEngine.at(-1)[0], PLUGIN_ID);
const contextEngine = contextEngineFactory({});
assert.equal(contextEngine.info.id, PLUGIN_ID);
assert.equal(contextEngine.info.ownsCompaction, false);
assert.deepEqual(await contextEngine.ingest({ sessionId: "ks-session", message: { role: "user", content: "kitchen" } }), {
  ingested: true,
});
const assembledContext = await contextEngine.assemble({
  sessionId: "ks-session",
  messages: [{ role: "user", content: "kitchen context" }],
});
assert.equal(assembledContext.messages.length, 1);
assert.match(assembledContext.systemPromptAddition, /Kitchen Sink context engine fixture is active/);
const contextCompaction = await contextEngine.compact({
  sessionId: "ks-session",
  sessionFile: "session.json",
  messages: [{ role: "user", content: "kitchen context compact" }],
});
assert.equal(contextCompaction.compacted, true);
assert.match(contextCompaction.result.summary, /Kitchen Sink compacted/);

const imageProvider = findRegistration("registerImageGenerationProvider", "kitchen-sink-image");
assert.equal(imageProvider.defaultModel, "kitchen-sink-image-v1");

const sleeps = [];
const {
  listKitchenHumanScenarios,
  runKitchenCommand,
  runKitchenHumanScenario,
  runKitchenImageTool,
  runKitchenScenario,
} = await import("../src/scenarios.js");
const { createKitchenSinkRuntime } = await import("../src/kitchen-runtime.js");
const { buildKitchenImageProvider } = await import("../src/runtime/providers.js");
const fastRuntime = createKitchenSinkRuntime({
  delayMs: 10_000,
  sleep: async (ms) => {
    sleeps.push(ms);
  },
  now: fixedNow(),
});
const imageResult = await fastRuntime.runImageJob({ prompt: "generate an image with kitchen sink" });
assert.deepEqual(sleeps, [10_000]);
assert.equal(imageResult.scenarioId, "image.generate");
assert.equal(imageResult.route, "provider:image");
assert.equal(imageResult.job.status, "completed");
assert.equal(imageResult.job.pluginId, "openclaw-kitchen-sink-fixture");
assert.equal(imageResult.job.progressPercent, 100);
assert.equal(imageResult.job.statusUrl, `kitchen://jobs/${imageResult.job.id}`);
assert.deepEqual(
  imageResult.job.timeline.map((entry) => entry.status),
  ["queued", "running", "completed"],
);
assert.equal(imageResult.job.output.contentHash, "e126064123bb13d8");
assert.equal(imageResult.image.metadata.pluginId, "openclaw-kitchen-sink-fixture");
assert.equal(imageResult.image.metadata.assetId, "office-lobby-sink");
assert.equal(imageResult.image.metadata.assetName, "kitchen_sink_office.png");
assert.equal(imageResult.image.metadata.source, "bundled-real-image");
assert.equal(imageResult.image.metadata.model, "kitchen-sink-image-v1");
assert.equal(imageResult.image.metadata.width, 1024);
assert.equal(imageResult.image.metadata.height, 1024);
assert.equal(imageResult.image.metadata.sizeBytes, 948291);
assert.equal(imageResult.image.metadata.sha256, "e126064123bb13d8ee01a22c204e079bc22397c103ed1c3a191c60d5ae3319aa");
assert.equal(imageResult.image.metadata.contentHash, "e126064123bb13d8");
assert.equal(imageResult.image.metadata.finishReason, "success");
assert.equal(imageResult.image.mimeType, "image/png");
assert.equal(imageResult.image.fileName, `${imageResult.job.id}.png`);
assert.deepEqual(
  [...imageResult.image.buffer.subarray(0, 8)],
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
);
assert.ok(imageResult.image.dataUrl.startsWith("data:image/png;base64,"));

assert.equal(imageProvider.capabilities.edit.enabled, true);
const fastImageProvider = buildKitchenImageProvider(fastRuntime);
const imageRequest = {
  provider: "kitchen-sink-image",
  prompt: "edit the kitchen sink fixture",
  model: "kitchen-sink-image-v1",
  cfg: {},
};
const inputImages = [{
  buffer: imageResult.image.buffer,
  mimeType: "image/png",
  fileName: "source.png",
}];
const { generateImage } = await import("openclaw/plugin-sdk/image-generation-runtime");
const hostImageRequest = {
  cfg: {},
  prompt: imageRequest.prompt,
  modelOverride: "kitchen-sink-image/kitchen-sink-image-v1",
};
const hostImageProviders = {
  getProvider: (id) => id === fastImageProvider.id ? fastImageProvider : undefined,
  listProviders: () => [fastImageProvider],
};
const editedImage = await generateImage({
  ...hostImageRequest,
  inputImages,
}, hostImageProviders);
assert.equal(editedImage.images.length, 1);
assert.equal(editedImage.images[0].mimeType, "image/png");
assert.equal(editedImage.images[0].metadata.assetName, "kitchen_sink_office.png");
assert.equal(editedImage.metadata.scenarioId, "image.edit");
assert.equal(editedImage.metadata.route, "provider:image-edit");
assert.equal(editedImage.metadata.job.scenarioId, "image.edit");
assert.equal(editedImage.metadata.job.route, "provider:image-edit");
assert.equal(editedImage.metadata.job.status, "completed");
assert.deepEqual(editedImage.images[0].buffer, imageResult.image.buffer);
assert.equal(editedImage.model, "kitchen-sink-image-v1");

for (const inputImages of [undefined, []]) {
  const generatedImage = await generateImage({ ...hostImageRequest, inputImages }, hostImageProviders);
  assert.equal(generatedImage.metadata.scenarioId, "image.generate");
  assert.equal(generatedImage.metadata.route, "provider:image");
  assert.equal(generatedImage.metadata.job.route, "provider:image");
  assert.deepEqual(generatedImage.images[0].buffer, imageResult.image.buffer);
}
await assert.rejects(
  fastImageProvider.generateImage({
    ...imageRequest,
    inputImages,
    prompt: "kitchen rate limit image",
  }),
  (error) => {
    assert.equal(error.name, "KitchenSinkProviderError");
    assert.equal(error.code, "rate_limited");
    assert.equal(error.statusCode, 429);
    assert.equal(error.retryable, true);
    assert.equal(error.retryAfterMs, 30_000);
    assert.equal(error.metadata.scenarioId, "image.edit");
    assert.equal(error.metadata.route, "provider:image-edit");
    assert.equal(error.metadata.job.route, "provider:image-edit");
    assert.equal(error.metadata.job.status, "failed");
    return true;
  },
);
for (const route of [undefined, "test:explicit-image-edit"]) {
  for (const failed of [false, true]) {
    const result = await fastRuntime.runScenario({
      scenario: "image.edit",
      prompt: failed ? "kitchen timeout image" : "edit the kitchen sink fixture",
      route,
    });
    assert.equal(result.scenarioId, "image.edit");
    assert.equal(result.route, route ?? "provider:image-edit");
    assert.equal(result.job.route, result.route);
    assert.equal(result.job.scenarioId, "image.edit");
    assert.equal(result.job.status, failed ? "failed" : "completed");
    if (failed) {
      assert.equal(result.error.code, "timeout");
    } else {
      assert.deepEqual(result.image.buffer, imageResult.image.buffer);
    }
  }
}

const humanScenarios = listKitchenHumanScenarios();
assert.deepEqual(
  humanScenarios.map((scenario) => scenario.id),
  [
    "dry.prefix-image",
    "live.openai-text-kitchen-image",
    "search.fetch.summarize",
    "channel.prefix-image",
    "hook.block-tool",
    "memory.compact-fixture",
  ],
);
const liveImageScenario = await runKitchenHumanScenario(fastRuntime, "live.openai-text-kitchen-image");
assert.equal(liveImageScenario.mode, "live-llm-compatible");
assert.equal(liveImageScenario.result.route, "human:live-llm-image-provider");
assert.equal(liveImageScenario.result.image.metadata.assetName, "kitchen_sink_office.png");
const searchFetchScenario = await runKitchenHumanScenario(fastRuntime, "search.fetch.summarize");
assert.equal(searchFetchScenario.result.search.results[0].id, "ks-result-image-provider");
assert.equal(searchFetchScenario.result.fetch.finalUrl, "kitchen://fixture/readme");
assert.match(searchFetchScenario.result.summary, /Kitchen Sink text fixture/);
const channelScenario = await runKitchenHumanScenario(fastRuntime, "channel.prefix-image");
assert.equal(channelScenario.result.delivery.channel, "kitchen-sink-channel");
assert.equal(channelScenario.result.delivery.meta.scenarioId, "image.generate");
const hookBlockScenario = await runKitchenHumanScenario(fastRuntime, "hook.block-tool");
assert.equal(hookBlockScenario.result.block, true);
assert.equal(hookBlockScenario.result.decision, "block");
const memoryScenario = await runKitchenHumanScenario(fastRuntime, "memory.compact-fixture");
assert.equal(memoryScenario.result.embedding.length, 8);
assert.equal(memoryScenario.result.memory[0].id, "ks-memory-runtime-surfaces");
assert.deepEqual(memoryScenario.result.compaction.preservedIdentifiers, ["ks_image_1f8a5a98"]);

sleeps.length = 0;
const failedImageResult = await fastRuntime.runImageJob({ prompt: "kitchen rate limit image" });
assert.deepEqual(sleeps, [10_000]);
assert.equal(failedImageResult.job.status, "failed");
assert.deepEqual(
  failedImageResult.job.timeline.map((entry) => entry.status),
  ["queued", "running", "failed"],
);
assert.equal(failedImageResult.error.code, "rate_limited");
assert.equal(failedImageResult.error.statusCode, 429);
assert.equal(failedImageResult.error.retryAfterMs, 30_000);

const failedToolResult = await runKitchenImageTool(fastRuntime, { prompt: "kitchen timeout image" });
assert.deepEqual(sleeps, [10_000, 10_000]);
assert.equal(failedToolResult.ok, false);
assert.equal(failedToolResult.error.code, "timeout");
assert.equal(failedToolResult.mediaUrl, undefined);

const scenarioResult = await runKitchenScenario(fastRuntime, {
  scenario: "web.fetch",
  url: "kitchen://fixture/redirect",
  route: "test:scenario-engine",
});
assert.equal(PLUGIN_ID, "openclaw-kitchen-sink-fixture");
assert.equal(scenarioResult.scenarioId, "web.fetch");
assert.equal(scenarioResult.route, "test:scenario-engine");
assert.equal(scenarioResult.ok, true);
assert.equal(scenarioResult.statusCode, 200);
assert.equal(scenarioResult.finalUrl, "kitchen://fixture/readme");
assert.equal(scenarioResult.redirects.length, 1);
assert.equal(scenarioResult.headers["x-kitchen-sink-fixture"], "true");
assert.match(scenarioResult.content, /deterministic document/);

const fetchCommand = await runKitchenCommand(fastRuntime, "fetch kitchen://fixture/redirect");
assert.equal(fetchCommand.channelData.kitchenSink.scenarioId, "web.fetch");
assert.equal(fetchCommand.channelData.kitchenSink.route, "prefix:kitchen");
assert.equal(fetchCommand.channelData.kitchenSink.ok, true);
assert.equal(fetchCommand.channelData.kitchenSink.statusCode, 200);
assert.equal(fetchCommand.channelData.kitchenSink.url, "kitchen://fixture/redirect");
assert.equal(fetchCommand.channelData.kitchenSink.finalUrl, "kitchen://fixture/readme");
assert.equal(fetchCommand.channelData.kitchenSink.redirects.length, 1);
assert.equal(fetchCommand.channelData.kitchenSink.redirects[0].to, "kitchen://fixture/readme");
assert.match(fetchCommand.text, /Kitchen Sink fetched/);

for (const url of [
  "kitchen://fixture/image-provider",
  "https://example.com/image.png",
]) {
  const reply = await runKitchenCommand(fastRuntime, `fetch ${url}`);
  assert.equal(reply.channelData.kitchenSink.scenarioId, "web.fetch");
  assert.equal(reply.channelData.kitchenSink.url, url);
  assert.equal(reply.channelData.kitchenSink.ok, true);
  assert.match(reply.text, /Kitchen Sink fetched/);
}
const failedFetchCommand = await runKitchenCommand(fastRuntime, "fetch kitchen://fixture/missing");
assert.equal(failedFetchCommand.channelData.kitchenSink.scenarioId, "web.fetch");
assert.equal(failedFetchCommand.channelData.kitchenSink.ok, false);
assert.equal(failedFetchCommand.channelData.kitchenSink.statusCode, 404);
assert.equal(failedFetchCommand.channelData.kitchenSink.error.code, "not_found");
assert.match(failedFetchCommand.text, /Kitchen Sink could not fetch/);
for (const [args, scenarioId] of [
  ["generate an image with the word fetch", "image.generate"],
  ["search kitchen fetch documentation", "web.search"],
]) {
  const reply = await runKitchenCommand(fastRuntime, args);
  assert.equal(reply.channelData.kitchenSink.scenarioId, scenarioId);
}

const mediaProvider = findRegistration("registerMediaUnderstandingProvider", "kitchen-sink-media");
assert.deepEqual(mediaProvider.resolveAuth(), {
  kind: "none",
  source: "kitchen-sink local fixture",
});
const mediaResult = await mediaProvider.describeImage({
  prompt: "what is in this image",
  model: "kitchen-sink-vision-v1",
});
assert.match(mediaResult.text, /Kitchen Sink media fixture/);
const audioDescription = await mediaProvider.transcribeAudio({
  buffer: Buffer.from("audio fixture"),
  prompt: "transcribe this kitchen audio",
});
assert.match(audioDescription.text, /Kitchen Sink transcript/);
assert.match(audioDescription.text, /13 bytes/);
assert.equal(audioDescription.segments.length, 2);
const videoDescription = await mediaProvider.describeVideo({ prompt: "describe kitchen video" });
assert.match(videoDescription.text, /three deterministic frames/);

const speechProvider = findRegistration("registerSpeechProvider", "kitchen-sink-speech");
const speechResult = await speechProvider.synthesize({ text: "say kitchen sink" });
assert.equal(speechResult.mimeType, "audio/wav");
assert.equal(speechResult.audioBuffer.subarray(0, 4).toString("ascii"), "RIFF");
assert.equal(speechResult.metadata.providerId, "kitchen-sink-speech");

const realtimeTranscriptionProvider = findRegistration(
  "registerRealtimeTranscriptionProvider",
  "kitchen-sink-realtime-transcription",
);
const realtimeTranscripts = [];
const realtimeSession = realtimeTranscriptionProvider.createSession({
  onPartial: (text) => realtimeTranscripts.push(["partial", text]),
  onTranscript: (text) => realtimeTranscripts.push(["final", text]),
});
const otherTranscripts = [];
const otherRealtimeSession = realtimeTranscriptionProvider.createSession({
  onTranscript: (text) => otherTranscripts.push(text),
});
assert.equal(realtimeSession.isConnected(), false);
realtimeSession.sendAudio(Buffer.from("ignored before connect"));
assert.deepEqual(realtimeTranscripts, []);
await realtimeSession.connect();
await realtimeSession.connect();
await otherRealtimeSession.connect();
assert.equal(realtimeSession.isConnected(), true);
realtimeSession.sendAudio(Buffer.from("abc"));
otherRealtimeSession.sendAudio(Buffer.from("other audio"));
realtimeSession.sendAudio(Buffer.from("de"));
assert.deepEqual(realtimeTranscripts, [
  ["partial", "Kitchen Sink partial transcript 1."],
  ["partial", "Kitchen Sink partial transcript 2."],
]);
assert.equal(realtimeSession.close(), undefined);
assert.equal(realtimeSession.isConnected(), false);
assert.equal(realtimeTranscripts.length, 3);
assert.equal(realtimeTranscripts[2][0], "final");
assert.match(realtimeTranscripts[2][1], /Kitchen Sink transcript for 5 bytes of audio/);
realtimeSession.sendAudio(Buffer.from("ignored after close"));
realtimeSession.close();
await assert.rejects(realtimeSession.connect(), /closed/);
assert.equal(realtimeTranscripts.length, 3);
assert.equal(otherRealtimeSession.isConnected(), true);
otherRealtimeSession.close();
assert.equal(otherTranscripts.length, 1);
assert.match(otherTranscripts[0], /Kitchen Sink transcript for 11 bytes of audio/);

const transferredTranscripts = [];
const transferredSession = realtimeTranscriptionProvider.createSession({
  onTranscript: (text) => transferredTranscripts.push(text),
});
await transferredSession.connect();
const transferableAudio = new Uint8Array([1, 2, 3]);
transferredSession.sendAudio(transferableAudio);
structuredClone(transferableAudio.buffer, { transfer: [transferableAudio.buffer] });
transferredSession.sendAudio("🦞");
transferredSession.close();
assert.match(transferredTranscripts[0], /Kitchen Sink transcript for 7 bytes of audio/);

const realtimeVoiceProvider = findRegistration("registerRealtimeVoiceProvider", "kitchen-sink-realtime-voice");
const realtimeVoiceEvents = [];
const realtimeBridge = realtimeVoiceProvider.createBridge({
  onEvent: (event) => realtimeVoiceEvents.push(["event", event]),
  onReady: (...args) => realtimeVoiceEvents.push(["ready", ...args]),
  onTranscript: (...args) => realtimeVoiceEvents.push(["transcript", ...args]),
  onClose: (...args) => realtimeVoiceEvents.push(["close", ...args]),
});
const otherVoiceTranscripts = [];
const otherRealtimeBridge = realtimeVoiceProvider.createBridge({
  onTranscript: (...args) => otherVoiceTranscripts.push(args),
});
assert.equal(realtimeBridge.isConnected(), false);
realtimeBridge.sendAudio(Buffer.from("ignored before connect"));
realtimeBridge.submitToolResult("early-call", { ignored: true });
assert.deepEqual(realtimeVoiceEvents, []);
await realtimeBridge.connect();
await realtimeBridge.connect();
await otherRealtimeBridge.connect();
assert.equal(realtimeBridge.isConnected(), true);
realtimeBridge.sendAudio(Buffer.from("abc"));
realtimeBridge.setMediaTimestamp(123);
realtimeBridge.submitToolResult("call-1", { ok: true }, { suppressResponse: true, willContinue: true });
realtimeBridge.acknowledgeMark("mark-1");
assert.equal(realtimeBridge.close(), undefined);
assert.equal(realtimeBridge.isConnected(), false);
assert.deepEqual(realtimeVoiceEvents, [
  ["event", { direction: "server", type: "connected", provider: "kitchen-sink-realtime-voice" }],
  ["ready"],
  ["transcript", "user", "Kitchen Sink realtime voice heard audio.", false],
  ["transcript", "user", "Kitchen Sink realtime voice heard audio.", true],
  ["event", { direction: "client", type: "media_timestamp", timestampMs: 123 }],
  ["event", {
    direction: "client",
    type: "tool_result",
    itemId: "call-1",
    result: { ok: true },
    options: { suppressResponse: true, willContinue: true },
  }],
  ["event", { direction: "client", type: "mark", mark: "mark-1" }],
  ["event", { direction: "server", type: "closed", audioChunks: 1 }],
  ["close", "completed"],
]);
const voiceEventCount = realtimeVoiceEvents.length;
realtimeBridge.sendAudio(Buffer.from("ignored after close"));
realtimeBridge.setMediaTimestamp(456);
realtimeBridge.submitToolResult("late-call", { ignored: true });
realtimeBridge.acknowledgeMark("late-mark");
realtimeBridge.close();
await assert.rejects(realtimeBridge.connect(), /closed/);
assert.equal(realtimeVoiceEvents.length, voiceEventCount);
assert.equal(otherRealtimeBridge.isConnected(), true);
assert.deepEqual(otherVoiceTranscripts, []);
otherRealtimeBridge.sendAudio(Buffer.from("other audio"));
otherRealtimeBridge.close();
assert.deepEqual(otherVoiceTranscripts, [
  ["user", "Kitchen Sink realtime voice heard audio.", false],
  ["user", "Kitchen Sink realtime voice heard audio.", true],
]);

for (const closeDuring of ["connected", "ready", "partial"]) {
  const callbacks = [];
  const bridge = realtimeVoiceProvider.createBridge({
    onEvent: (event) => {
      if (event.type === "connected" && closeDuring === "connected") {
        bridge.close();
      }
    },
    onReady: () => {
      callbacks.push("ready");
      if (closeDuring === "ready") {
        bridge.close();
      }
    },
    onTranscript: (_role, _text, final) => {
      callbacks.push(final ? "final" : "partial");
      if (closeDuring === "partial") {
        bridge.close();
      }
    },
    onClose: () => {
      callbacks.push("close");
      bridge.close();
    },
  });
  await bridge.connect();
  bridge.sendAudio(Buffer.from("abc"));
  assert.equal(bridge.isConnected(), false);
  assert.deepEqual(
    callbacks,
    closeDuring === "connected"
      ? ["close"]
      : closeDuring === "ready"
        ? ["ready", "close"]
        : ["ready", "partial", "close"],
  );
}

const videoProvider = findRegistration("registerVideoGenerationProvider", "kitchen-sink-video");
const videoResult = await videoProvider.generateVideo({ prompt: "kitchen video" });
assert.equal(videoResult.videos[0].mimeType, "application/vnd.openclaw.kitchen-video+json");
assert.ok(Buffer.isBuffer(videoResult.videos[0].buffer));
assert.ok(videoResult.videos[0].buffer.byteLength > 0);
assert.equal(videoResult.job.status, "completed");

const musicProvider = findRegistration("registerMusicGenerationProvider", "kitchen-sink-music");
const musicResult = await musicProvider.generateMusic({ prompt: "kitchen song" });
assert.equal(musicResult.tracks[0].mimeType, "audio/wav");
const musicTrack = musicResult.tracks[0];
assert.ok(Buffer.isBuffer(musicTrack.buffer));
assert.ok(musicTrack.buffer.byteLength > 44);
assert.equal(musicTrack.buffer.subarray(0, 4).toString("ascii"), "RIFF");
assert.equal(musicTrack.buffer.subarray(8, 12).toString("ascii"), "WAVE");
assert.equal(musicTrack.audioBuffer, musicTrack.buffer);
assert.deepEqual(Buffer.from(musicTrack.dataUrl.split(",")[1], "base64"), musicTrack.buffer);
assert.equal(musicTrack.metadata.sizeBytes, musicTrack.buffer.byteLength);

const searchProvider = findRegistration("registerWebSearchProvider", "kitchen-sink-search");
const searchTool = searchProvider.createTool({});
const searchResult = await searchTool.execute({ query: "kitchen sink image provider" });
assert.equal(searchResult.results.length, 3);
assert.equal(searchResult.provider, "kitchen-sink-search");
assert.equal(searchResult.ok, true);
assert.equal(searchResult.statusCode, 200);
assert.equal(searchResult.results[0].id, "ks-result-image-provider");
assert.equal(searchResult.results[0].metadata.provider, "kitchen-sink-image");
const emptySearchResult = await searchTool.execute({ query: "kitchen empty results" });
assert.equal(emptySearchResult.ok, true);
assert.equal(emptySearchResult.results.length, 0);

const textProvider = findRegistration("registerProvider", "kitchen-sink-llm");
const catalog = await textProvider.staticCatalog.run({ config: {}, env: {} });
assert.equal(catalog.provider.models[0].id, "kitchen-sink-text-v1");
assert.equal(catalog.provider.models[0].api, "kitchen-sink");
const dynamicModel = textProvider.resolveDynamicModel({
  provider: "kitchen-sink-llm",
  modelId: "kitchen-sink-text-v1",
});
assert.equal(dynamicModel.provider, "kitchen-sink-llm");
assert.equal(dynamicModel.baseUrl, "kitchen-sink://local");
assert.equal(dynamicModel.reasoning, false);
const authResult = await textProvider.auth[0].run();
assert.equal(authResult.profiles[0].id, "kitchen-sink-local");
const streamFn = textProvider.createStreamFn({});
const stream = streamFn(catalog.provider.models[0], {
  messages: [{ role: "user", content: "kitchen explain text inference", timestamp: 0 }],
});
const streamEvents = [];
for await (const event of stream) {
  streamEvents.push(event.type);
}
const streamMessage = await stream.result();
assert.deepEqual(streamEvents, ["start", "text_start", "text_delta", "text_end", "done"]);
assert.match(streamMessage.content[0].text, /kitchen explain text inference/);
assert.ok(streamMessage.usage.totalTokens > 0);

const embeddingAdapter = registrations.registerEmbeddingProvider.at(-1)?.[0];
assert.equal(embeddingAdapter?.id, "kitchen-sink-embedding");
const embeddingInstance = await embeddingAdapter.create({ model: "kitchen-sink-embed-v1" });
assert.equal(embeddingInstance.provider.id, "kitchen-sink-embedding");
assert.equal(embeddingInstance.provider.model, "kitchen-sink-embed-v1");
assert.equal((await embeddingInstance.provider.embed("kitchen generic embedding")).length, 8);
assert.equal((await embeddingInstance.provider.embedBatch(["one", "two"])).length, 2);

const memoryCorpus = findRegistration("registerMemoryCorpusSupplement", "kitchen-sink-memory-corpus");
const memorySearch = await memoryCorpus.search({ query: "runtime surfaces" });
assert.equal(memorySearch[0].id, "ks-memory-runtime-surfaces");
assert.equal(memorySearch[0].corpus, "wiki");
assert.equal(memorySearch[0].source, "kitchen-sink-embedding");
const memoryRead = await memoryCorpus.get({ lookup: "ks-memory-runtime-surfaces" });
assert.match(memoryRead.content, /providers, channels, hooks/);
assert.equal(memoryRead.fromLine, 1);
assert.equal(memoryRead.lineCount, 1);
assert.deepEqual(
  await memoryCorpus.get({
    lookup: "ks-memory-runtime-surfaces",
    fromLine: 2,
    lineCount: 1,
  }),
  {
    ...memoryRead,
    content: "",
    fromLine: 2,
    lineCount: 0,
  },
);
assert.equal(
  await memoryCorpus.get({ lookup: "missing-kitchen-memory" }),
  null,
);

const compactionProvider = findRegistration("registerCompactionProvider", "kitchen-sink-compaction");
const compacted = await compactionProvider.compact({
  messages: [{ role: "user", content: "remember job ks_image_1f8a5a98 and the image fixture" }],
});
assert.match(compacted.summary, /Kitchen Sink compacted/);
assert.deepEqual(compacted.preservedIdentifiers, ["ks_image_1f8a5a98"]);

for (const messages of [[], [{ role: "user", content: "remember job ks_image_1f8a5a98" }]]) {
  const summary = await compactionProvider.summarize({ messages });
  assert.equal(typeof summary, "string", "host compaction requires summary text, not fixture metadata");
  assert.match(summary, /Kitchen Sink compacted/);
  if (messages.length > 0) {
    assert.match(summary, /ks_image_1f8a5a98/);
  }
}

const memoryPromptSupplement = registrations.registerMemoryPromptSupplement.at(-1)[0];
const memoryPromptLines = memoryPromptSupplement({ availableTools: new Set(), citationsMode: "off" });
assert.ok(Array.isArray(memoryPromptLines), "host prompt assembly requires an immediate array");
assert.ok(memoryPromptLines.every((line) => typeof line === "string"));
assert.match(memoryPromptLines.join("\n"), /Use kitchen_sink_search/);

const middleware = registrations.registerAgentToolResultMiddleware.at(-1);
assert.equal(typeof middleware?.[0], "function");
assert.deepEqual(middleware[1].runtimes, ["openclaw", "codex"]);
const middlewareResult = await middleware[0]({ result: { content: [{ type: "text", text: "tool output" }] } });
assert.equal(middlewareResult.metadata.kitchenSinkToolResultMiddleware, true);

const service = registrations.registerService.map(([value]) => value).at(-1);
assert.equal(service.id, "kitchen-sink-service");
assert.equal((await service.probe()).state, "ready");
assert.equal((await service.start()).state, "started");

const httpRoute = findRegistration("registerHttpRoute", "kitchen-sink-http-status");
let httpBody = "";
const httpResult = await httpRoute.handler({}, {
  setHeader: () => {},
  end: (body) => {
    httpBody = body;
  },
});
assert.equal(httpRoute.path, "/kitchen-sink/status");
assert.equal(httpResult.ok, true);
assert.match(httpBody, /openclaw-kitchen-sink-fixture/);

const gatewayMethod = registrations.registerGatewayMethod.find(([name]) => name === "kitchen.status");
assert.ok(gatewayMethod, "registers kitchen.status gateway method");
const gatewayResponses = [];
await gatewayMethod[1]({
  req: { type: "req", id: "kitchen-status-test", method: "kitchen.status", params: {} },
  params: {},
  respond: (...response) => gatewayResponses.push(response),
});
assert.equal(gatewayResponses.length, 1, "kitchen.status responds exactly once");
assert.deepEqual(gatewayResponses[0], [true, {
  ok: true,
  pluginId: "openclaw-kitchen-sink-fixture",
  providerIds: [
    "kitchen-sink-speech",
    "kitchen-sink-realtime-transcription",
    "kitchen-sink-realtime-voice",
    "kitchen-sink-video",
    "kitchen-sink-music",
    "kitchen-sink-embedding",
    "kitchen-sink-compaction",
  ],
}]);

const cliRegistration = registrations.registerCli.at(-1);
assert.equal(typeof cliRegistration?.[0], "function");
assert.equal(cliRegistration[1].descriptors[0].name, "kitchen-sink");
assert.equal(cliRegistration[1].descriptors[0].hasSubcommands, false);
const cliCommands = [];
await cliRegistration[0]({
  program: {
    command(name) {
      const command = {
        name,
        descriptionText: "",
        actionHandler: null,
        options: [],
        description(text) {
          this.descriptionText = text;
          return this;
        },
        option(...args) {
          this.options.push(args);
          return this;
        },
        action(handler) {
          this.actionHandler = handler;
          return this;
        },
      };
      cliCommands.push(command);
      return command;
    },
  },
});
assert.equal(cliCommands[0]?.descriptionText, "Show Kitchen Sink fixture status.");
assert.equal(typeof cliCommands[0]?.actionHandler, "function");

const nodeCliRegistration = registrations.registerNodeCliFeature.at(-1);
assert.equal(typeof nodeCliRegistration?.[0], "function");
assert.equal(nodeCliRegistration[1].descriptors[0].name, "kitchen-sink-node-cli-feature");
const nodeCommands = [];
await nodeCliRegistration[0]({
  program: {
    command(name) {
      const command = {
        name,
        descriptionText: "",
        actionHandler: null,
        description(text) {
          this.descriptionText = text;
          return this;
        },
        action(handler) {
          this.actionHandler = handler;
          return this;
        },
      };
      nodeCommands.push(command);
      return command;
    },
  },
  parentPath: ["nodes"],
  config: {},
  logger: console,
});
assert.equal(nodeCommands[0]?.name, "kitchen-sink-node-cli-feature");
assert.equal(nodeCommands[0]?.descriptionText, "Kitchen Sink node CLI feature fixture.");
assert.equal(typeof nodeCommands[0]?.actionHandler, "function");

const transcriptSourceProvider = findRegistration(
  "registerTranscriptSourceProvider",
  "kitchen-sink-transcript-source-provider",
);
assert.deepEqual(transcriptSourceProvider.sourceKinds, ["posthoc-transcript"]);
const meetingTranscript = await transcriptSourceProvider.importTranscript({
  session: {
    sessionId: "kitchen-sink-transcript-session",
    source: { providerId: "kitchen-sink-transcript-source-provider", kind: "posthoc-transcript" },
  },
  text: "Kitchen Sink meeting notes fixture",
});
assert.match(meetingTranscript[0].text, /Kitchen Sink meeting notes fixture/);

const imageTool = findRegistration("registerTool", "kitchen_sink_image_job");
assert.equal(typeof imageTool.execute, "function");
sleeps.length = 0;
const imageToolInputResult = await buildKitchenImageTool(fastRuntime).execute("ks-tool-call-image", {
  prompt: "kitchen image tool input",
});
assert.equal(imageToolInputResult.job.prompt, "kitchen image tool input");
assert.equal(imageToolInputResult.route, "tool:kitchen_sink_image_job");
assert.deepEqual(sleeps, [10_000]);
const textToolInputResult = await buildKitchenTextTool(fastRuntime).execute("ks-tool-call-text", {
  prompt: "kitchen text tool input",
});
assert.equal(textToolInputResult.job.prompt, "kitchen text tool input");
assert.equal(textToolInputResult.route, "tool:kitchen_sink_text");
assert.equal(
  (
    await buildKitchenSearchTool().execute("ks-tool-call-search", {
      query: "kitchen search tool input",
    })
  ).query,
  "kitchen search tool input",
);

const { KITCHEN_SINK_EXPECTED_DIAGNOSTICS } = await import("../src/personality.js");
assert.deepEqual(KITCHEN_SINK_EXPECTED_DIAGNOSTICS.conformance, []);
assert.ok(
  KITCHEN_SINK_EXPECTED_DIAGNOSTICS.full.includes(
    "agent tool result middleware must be a function",
  ),
);

const conformance = capturePluginRegistration(plugin, { personality: "conformance" });
assert.ok(
  conformance.registerCommand?.some(([command]) => command.name === "kitchen"),
  "conformance registers usable commands",
);
assert.ok(
  conformance.registerChannel?.some(([channel]) => channel.id === "kitchen-sink-channel"),
  "conformance registers the usable channel",
);
assert.equal(conformance.registerAgentToolResultMiddleware.length, 1);
assert.equal(typeof conformance.registerAgentToolResultMiddleware[0][0], "function");
assert.equal(
  conformance.registerChannel?.some(([channel]) => channel.id === "kitchen-sink-channel-probe"),
  false,
);

const adversarial = capturePluginRegistration(plugin, { personality: "adversarial" });
for (const [personality, captured] of [["full", registrations], ["adversarial", adversarial]]) {
  assert.equal(
    KITCHEN_SINK_EXPECTED_DIAGNOSTICS[personality].includes(
      "agent executor controller requires an absolute workspaceDirectory",
    ),
    Boolean(captured.registerAgentExecutorController?.length),
    `${personality}: executor diagnostic follows the generated registrar surface`,
  );
}
assert.equal(conformance.registerAgentExecutorController, undefined);
assert.equal(
  adversarial.registerCommand?.some(([command]) => command.name === "kitchen"),
  false,
);
assert.equal(
  adversarial.registerChannel?.some(([channel]) => channel.id === "kitchen-sink-channel"),
  false,
);
assert.ok(
  adversarial.registerChannel?.some(([channel]) => channel.id === "kitchen-sink-channel-probe"),
  "adversarial registers generated invalid channel probe",
);
const supportsCompactionProbe = generatedRegistrarNames.includes("registerCompactionProvider");
for (const [personality, captured] of [["full", registrations], ["adversarial", adversarial]]) {
  assert.equal(
    captured.registerCompactionProvider?.some(
      ([provider]) => provider.id === "kitchen-sink-compaction-provider",
    ) ?? false,
    supportsCompactionProbe,
    `${personality}: invalid compaction probe follows the generated registrar surface`,
  );
  assert.equal(
    KITCHEN_SINK_EXPECTED_DIAGNOSTICS[personality].includes(
      'compaction provider "kitchen-sink-compaction-provider" registration missing summarize',
    ),
    supportsCompactionProbe,
    `${personality}: compaction diagnostic follows the generated registrar surface`,
  );
}

console.log("Kitchen runtime OK");
