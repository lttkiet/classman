"use client";

import Script from "next/script";

type SwaggerWindow = Window & {
  SwaggerUIBundle?: (options: Record<string, unknown>) => unknown;
  ui?: unknown;
};

export default function DocsClient() {
  return (
    <>
      <link
        rel="stylesheet"
        href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"
      />
      <div id="swagger-ui" />
      <Script
        src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"
        strategy="afterInteractive"
        onLoad={() => {
          const swaggerWindow = window as SwaggerWindow;
          const SwaggerUIBundle = swaggerWindow.SwaggerUIBundle;
          if (SwaggerUIBundle) {
            swaggerWindow.ui = SwaggerUIBundle({
              url: "/openapi.yaml",
              dom_id: "#swagger-ui",
            });
          }
        }}
      />
    </>
  );
}
