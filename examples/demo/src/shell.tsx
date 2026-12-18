import { h, type VNode } from "@nase/jsx";
import { Route } from "./router";
import { Header } from "./components/Header";
import { Footer } from "./components/Footer";
import { HomeSite } from "./sites/home/HomeSite";
import { ArticleSite } from "./sites/article/ArticleSite";
import { PlaygroundSite } from "./sites/playground/PlaygroundSite";
import { RouterSite } from "./sites/router/RouterSite";
import { NotFoundSite } from "./sites/router/NotFoundSite";

export function Shell(): VNode {
  return (
    <div class="shell">
      <Header />
      <main class="shell-main">
        <Route
          routes={{
            home: () => <HomeSite />,
            article: () => <ArticleSite />,
            playground: () => <PlaygroundSite />,
            routerIndex: (value) => <RouterSite value={value} />,
            routerDetail: (value) => <RouterSite value={value} />,
            notFound: (value) => <NotFoundSite value={value} />,
          }}
        />
      </main>
      <Footer />
    </div>
  );
}
