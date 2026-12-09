// El código de Node.js va en un archivo aparte: así no entra al paquete del entorno edge.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBillingReconcile } = await import("./instrumentation-node");
    startBillingReconcile();
  }
}
