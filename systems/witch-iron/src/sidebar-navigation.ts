export type SidebarTabController = {
  changeTab?: (tab: string, group?: string) => unknown | Promise<unknown>;
  activateTab?: (tab: string) => unknown | Promise<unknown>;
};

export async function activateSidebarTab(sidebar: SidebarTabController, tab: string, group = "primary"): Promise<void> {
  if (typeof sidebar.changeTab === "function") {
    await sidebar.changeTab(tab, group);
    return;
  }
  if (typeof sidebar.activateTab === "function") {
    await sidebar.activateTab(tab);
    return;
  }
  throw new Error(`SIDEBAR_TAB_NAVIGATION_UNAVAILABLE:${tab}`);
}
