import { describe, expect, it } from "vitest";
import { splitVdiBrandText } from "./vdiBrandText";

describe("splitVdiBrandText", () => {
  it("preserva o texto, a pontuação, o espaçamento e a capitalização original", () => {
    expect(splitVdiBrandText("Conheça o Método VDI, depois MÉTODO   VDI!")).toEqual([
      { type: "text", value: "Conheça o " },
      { type: "brand", method: "Método", separator: " ", acronym: "VDI" },
      { type: "text", value: ", depois " },
      { type: "brand", method: "MÉTODO", separator: "   ", acronym: "VDI" },
      { type: "text", value: "!" },
    ]);
  });

  it("não transforma palavras parecidas nem menções sem VDI", () => {
    const value = "metodologia, método isolado e VDI";
    expect(splitVdiBrandText(value)).toEqual([{ type: "text", value }]);
  });
});
