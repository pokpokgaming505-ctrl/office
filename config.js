// Public Repo হলে এখানে কোনো Key/Token বসাবেন না — অ্যাপের Settings/Security থেকে দিন!
window.APP_CONFIG = {
  APP_TITLE: "Personal Workspace",
  AGENT_NAME: "Sales Executive",
  GEMINI_API_KEY: "", // <-- LINE 5 (Public Repo হলে "" রাখুন; Private/Local হলে এখানে দিন)
  GEMINI_MODEL: "gemini-3.8-flash",

  GITHUB_SYNC_MODE: "local", // Settings থেকে E2E Encrypted Gist/Repo চালু করুন
  GITHUB_TOKEN: "",
  GITHUB_GIST_ID: "",
  GITHUB_REPO: "",
  GITHUB_DATA_PATH: "data/orders.json",

  DEFAULT_INSIDE_DHAKA_FEE: 60,
  DEFAULT_OUTSIDE_DHAKA_FEE: 120
};
