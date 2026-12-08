function closeHttp(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeIdleConnections?.();
  });
}

export function createServiceLifecycle() {
  const pending = new Set();
  const stopHooks = [];
  let stopping = false;
  let shutdownTask;

  function trackWork(work) {
    pending.add(work);
    const finished = () => pending.delete(work);
    work.then(finished, finished);
    return work;
  }

  function onStop(stop) {
    if (stopping) stop();
    else stopHooks.push(stop);
  }

  function shutdown({ server, initialized, closeDatabase, timeoutMs = 30_000 }) {
    if (shutdownTask) return shutdownTask;
    stopping = true;
    for (const stop of stopHooks) stop();

    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        server?.closeAllConnections?.();
        reject(new Error('服务停止超时，未完成任务将按原有重启规则处理'));
      }, timeoutMs);
    });
    const drain = async () => {
      const settled = initialized.catch(() => {});
      if (server?.listening) await Promise.all([closeHttp(server), settled]);
      else {
        await settled;
        if (server?.listening) await closeHttp(server);
      }
      while (pending.size) await Promise.allSettled(pending);
      await closeDatabase();
    };
    shutdownTask = Promise.race([drain(), deadline]).finally(() => clearTimeout(timer));
    return shutdownTask;
  }

  return {
    get stopping() {
      return stopping;
    },
    trackWork,
    onStop,
    shutdown,
  };
}
