import { afterEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { assertSimulation, isSimulation, simulationNotice } from "@/lib/simulation";
import { SIMULATION_NOTICE, SIMULATION_ONLY } from "@/lib/simulation-labels";
import { SimulationNotice } from "@/components/shell/simulation-notice";

afterEach(() => vi.unstubAllEnvs());

describe("isSimulation", () => {
  it.each(["true", "TRUE", "True", " true ", "true\n", "\ttrue"])("is on for %j", (value) => {
    expect(isSimulation({ SIMULATION_MODE: value })).toBe(true);
  });
  it.each([undefined, "", " ", "1", "yes", "on", "false", "tru", "true1", '"true"', "t rue", "truee"])("is off for %j", (value) => {
    expect(isSimulation({ SIMULATION_MODE: value })).toBe(false);
  });

  it("reads the process environment on every call", () => {
    expect(isSimulation()).toBe(false); // the vitest config pins it off
    vi.stubEnv("SIMULATION_MODE", "true");
    expect(isSimulation()).toBe(true);
    vi.stubEnv("SIMULATION_MODE", "false");
    expect(isSimulation()).toBe(false);
  });
});

describe("the notice", () => {
  it("refuses when off and says so", () => {
    expect(() => assertSimulation()).toThrow(new ValidationError(SIMULATION_ONLY));
    expect(SIMULATION_ONLY).toBe("This is only available in simulation mode");
  });

  it("passes and shows the exact notice when on", () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    expect(() => assertSimulation()).not.toThrow();
    expect(simulationNotice()).toBe("Student project: all prices, balances and results are simulated. No real money.");
    expect(SIMULATION_NOTICE).toBe(simulationNotice());
    const element = SimulationNotice({ className: "mt-2" });
    expect(element).not.toBeNull();
    expect(element?.props["data-testid"]).toBe("simulation-notice");
    expect(element?.props.role).toBe("note");
    expect(element?.props.className).toContain("text-muted-foreground");
    expect(element?.props.children).toBe(SIMULATION_NOTICE);
  });

  it("renders nothing when off", () => {
    expect(simulationNotice()).toBeNull();
    expect(SimulationNotice({})).toBeNull();
  });
});
