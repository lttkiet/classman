"use client";

import Script from "next/script";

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
          const SwaggerUIBundle = (window as any).SwaggerUIBundle;
          if (SwaggerUIBundle) {
            (window as any).ui = SwaggerUIBundle({
              url: "/openapi.yaml",
              dom_id: "#swagger-ui",
            });
          }
        }}
      />
    </>
  );
}
