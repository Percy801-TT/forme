import { Suspense } from "react";
import ScenePage from "./scene-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ScenePage />
    </Suspense>
  );
}
