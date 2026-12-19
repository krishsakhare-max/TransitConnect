import ahmedabad from "./ahmedabad.js";
import bangalore from "./bangalore.js";

export const cityConfigs = {
  bangalore,
  ahmedabad,
};

export const cityOrder = ["bangalore", "ahmedabad"];

export const cityShortList = cityOrder.map((cityId) => cityConfigs[cityId]);
