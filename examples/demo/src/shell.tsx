import { h, type VNode } from "@nase/jsx";
import { RouterWhen } from "./router";
import { Header } from "./components/Header";
import { Footer } from "./components/Footer";
import { homeSite } from "./sites/home/HomeSite";
import { articleSite } from "./sites/article/ArticleSite";
import { playgroundSite } from "./sites/playground/PlaygroundSite";
import { revisionSite } from "./sites/revision/RevisionSite";
import { RouterSite } from "./sites/router/RouterSite";
import { NotFoundSite } from "./sites/router/NotFoundSite";

export function Shell(): VNode {
  return (
    <div class="shell">
      <Header />
      <main class="shell-main">
        <RouterWhen state="home">{() => homeSite()}</RouterWhen>
        <RouterWhen state="article">{(_initial, signal) => articleSite(signal)}</RouterWhen>
        <RouterWhen state="playground">{() => playgroundSite()}</RouterWhen>
        <RouterWhen state="revision">{() => revisionSite()}</RouterWhen>
        <RouterWhen state="router" render={(value) => <RouterSite value={value} />} />
        <RouterWhen state="notFound" render={(value) => <NotFoundSite value={value} />} />
      </main>
      <Footer />
    </div>
  );
}
