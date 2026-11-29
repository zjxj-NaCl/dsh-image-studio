import { createAgentConversation } from "./bridge.js";
const CONVERSATION_ROUTE = "/plugins/dsh-image-studio/conversation";
const MOUNT_WAIT_MS = 1000;
const conversationServices = ["agents", "agentDefaultModel"];
export function applyConversation(ctx, { readBody, sendJson }) {
  if (typeof ctx.inject !== "function") return
	let conversation;
	// Cordis settles an injected fiber on a later microtask, so a request can
	// arrive before the mount callback has run. Each mount cycle gets its own
	// barrier so a remount (service replaced) is awaited too, not just the first.
	const readiness = { cycle: 0, readyCycle: 0 };
	let ready = Promise.resolve();
	// One dedicated DSH agent conversation drives the panel's chat surface. The
	// inner fiber sees only the services declared above, and is rebuilt if one of
	// them is replaced. Nothing is spawned until the first request reaches it.
	const mountConversation = ctx.inject(conversationServices, (services) => {
		// Install the new barrier before anything else: the previous one is already
		// resolved, so a request arriving mid-remount would otherwise read stale
		// readiness. `readiness.readyCycle` only advances once the bridge exists.
		let settle;
		ready = new Promise((resolve) => {
			settle = resolve;
		});
		readiness.cycle += 1;
		const bridge = createAgentConversation(services, {
			cwd: process.cwd(),
			readBody: async (req) => {
				const text = await readBody(req);
				if (text === void 0) return void 0;
				try {
					return JSON.parse(text);
				} catch {
					throw new Error("请求体不是合法 JSON");
				}
			},
			log: (message) => {
				console.warn("[dsh-image-studio] " + message);
			}
		});
		conversation = bridge;
		// The current cycle is live now; make it observable without depending on
		// `mountConversation.state`, which is internal to Cordis.
		readiness.readyCycle = readiness.cycle;
		settle();
		return () => {
			// A dependency change can unwind this mount between two requests, so the
			// bridge must never leave a rejection behind when it is dropped.
			if (conversation === bridge) conversation = undefined;
			Promise.resolve().then(() => bridge.dispose()).catch(() => {});
		};
	});
	ctx.effect(() => () => {
		try {
			mountConversation.dispose();
		} catch (error) {
			// The host is already unwinding this plugin.
		}
	}, "dsh-image-studio: conversation mount");
	/**
	* Name the services that are still missing, for a readable panel message.
	*
	* @returns the missing service names.
	*/
	function missingServices() {
		if (typeof ctx.get !== "function") return conversationServices.slice();
		const missing = conversationServices.filter((service) => ctx.get(service) === undefined);
		return missing.length > 0 ? missing : conversationServices.slice();
	}
	/**
	* Wait for the configured services, but never forever.
	*
	* A permanently missing service leaves the injected fiber inactive for good,
	* so the wait has to end on its own and let the route explain itself.
	*
	* @returns a promise that settles once services are up or the wait expires.
	*/
	function waitForReady() {
		if (readiness.cycle > 0 && readiness.readyCycle === readiness.cycle) return ready;
		return Promise.race([ready, new Promise((resolve) => setTimeout(resolve, MOUNT_WAIT_MS))]);
	}
	ctx.effect(() => ctx.webServer.register({
		kind: "prefix",
		path: CONVERSATION_ROUTE,
		handler: async (req, res) => {
			// Without the declared services no bridge ever appears; answer with the
			// reason instead of an opaque Cordis reflection error.
			await waitForReady();
			if (conversation === undefined) {
				const missing = missingServices();
				const message = missing.length > 0
					? "当前 DSH 宿主没有暴露 " + missing.join(" / ") + " 服务，无法建立原生 Agent 对话。"
					: "原生 Agent 对话尚未就绪（等待 agents / agentDefaultModel 注入）。";
				sendJson(res, 503, { error: message, unavailable: message });
				return;
			}
			await conversation.serve(req, res, sendJson);
		}
	}), "dsh-image-studio: conversation routes");
}
