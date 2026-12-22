import { createRoot } from "react-dom/client";
import Admin from "./components/wod/admin";
import Tracker from "./components/wod/tracker";
import Display, { OwnerDisplay } from "./components/wod/display";
import Vacations, { Invite } from "./components/vacations";
import "./globals.css";
import "./tracking.css";
import "./vacations.css";

const root = document.getElementById("app")!;
const initial = JSON.parse(document.getElementById("initial")!.textContent!);
const pages = {
  vacations: <Vacations initial={initial}/>,
  invite: <Invite/>,
  admin: <Admin initial={initial}/>,
  results: <Tracker initial={initial}/>,
  tv: <Display initial={initial}/>,
  ownerTV: <OwnerDisplay initial={initial}/>,
};
createRoot(root).render(pages[root.dataset.page as keyof typeof pages]);
