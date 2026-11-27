import { Suspense } from "react";
import { ScannerLogin } from "./scanner-login";

export default function ScanLoginPage() {
  return (
    <Suspense fallback={null}>
      <ScannerLogin />
    </Suspense>
  );
}
