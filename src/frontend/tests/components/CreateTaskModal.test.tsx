import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CreateTaskModal from "../../src/components/tasks/CreateTaskModal";
import {
  TASK_REGISTRY,
  type TaskTypeDefinition,
} from "../../src/data/taskRegistry";

vi.mock("../../src/api/robotApi", () => ({
  listRobots: vi.fn(async () => [
    {
      id: "robot-a",
      address: "192.168.1.10",
      addressType: "ip",
      alias: "Robot A",
      port: 22,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "robot-b",
      address: "192.168.1.11",
      addressType: "ip",
      alias: "Robot B",
      port: 22,
      createdAt: "",
      updatedAt: "",
    },
  ]),
}));

vi.mock("../../src/api/artifactApi", () => ({
  artifactApi: {
    list: vi.fn(async () => ({ items: [] })),
  },
}));

function getConfigureRobotNetworkDefinition(): TaskTypeDefinition {
  const def = TASK_REGISTRY.taskTypes.find(
    (taskType) => taskType.type === "configure-robot-network"
  );
  if (!def) {
    throw new Error("configure-robot-network task type is not registered");
  }
  return def;
}

function renderModal(onCreate = vi.fn(async () => undefined)) {
  const def = getConfigureRobotNetworkDefinition();
  render(
    <CreateTaskModal
      open
      solutionId="solution-1"
      taskTypes={[def]}
      onClose={vi.fn()}
      onCreate={onCreate}
    />
  );
  return { def, onCreate };
}

async function goToParamsStep() {
  fireEvent.click(await screen.findByText("Configure Robot Network"));
  fireEvent.click(screen.getByText("Next"));
  fireEvent.click(await screen.findByLabelText("Select Robot A"));
  fireEvent.click(screen.getByText("Next"));
  await waitFor(() => {
    expect(document.getElementById("param-securityType")).not.toBeNull();
  });
}

describe("CreateTaskModal - Configure Robot Network", () => {
  it("TC-UNIT-FE-CRN-002: adjusts username/password visibility, masks password, and submits all params", async () => {
    const { def, onCreate } = renderModal();
    await goToParamsStep();

    expect(document.getElementById("param-ssid")).not.toBeNull();
    expect(document.getElementById("param-username")).toBeNull();
    expect(document.getElementById("param-password")).toBeNull();

    const securitySelect = document.getElementById(
      "param-securityType"
    ) as HTMLSelectElement;
    fireEvent.change(securitySelect, { target: { value: "wpa-eap" } });

    const usernameInput = document.getElementById(
      "param-username"
    ) as HTMLInputElement | null;
    const passwordInput = document.getElementById(
      "param-password"
    ) as HTMLInputElement | null;
    expect(usernameInput).not.toBeNull();
    expect(passwordInput).not.toBeNull();
    expect(passwordInput?.type).toBe("password");

    const ssidInput = document.getElementById("param-ssid") as HTMLInputElement;
    fireEvent.change(ssidInput, { target: { value: "RobotOpsTestWiFi" } });
    fireEvent.change(usernameInput!, { target: { value: "ops@example.com" } });
    fireEvent.change(passwordInput!, { target: { value: "EapPassw0rd!" } });

    const nextButton = () =>
      screen.getByText("Next").closest("button") as HTMLButtonElement;
    expect(nextButton().disabled).toBe(false);

    fireEvent.change(securitySelect, { target: { value: "wpa-psk" } });
    expect(document.getElementById("param-username")).toBeNull();
    const pskPasswordInput = document.getElementById(
      "param-password"
    ) as HTMLInputElement;
    expect(pskPasswordInput.value).toBe("");
    expect(nextButton().disabled).toBe(true);

    fireEvent.change(pskPasswordInput, {
      target: { value: "TestPassw0rd!" },
    });
    expect(nextButton().disabled).toBe(false);
    fireEvent.click(screen.getByText("Next"));

    expect(screen.getByText("••••••••")).toBeInTheDocument();
    expect(screen.queryByText("TestPassw0rd!")).toBeNull();
    expect(screen.queryByText("Username:")).toBeNull();

    const createButton = screen.getByText("Create").closest("button") as HTMLButtonElement;
    fireEvent.click(createButton);

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledTimes(1);
    });
    expect(onCreate).toHaveBeenCalledWith(
      ["robot-a"],
      [],
      def,
      {
        securityType: "wpa-psk",
        ssid: "RobotOpsTestWiFi",
        username: "",
        password: "TestPassw0rd!",
      }
    );
  });

  it("TC-UNIT-FE-CRN-002b: Open network requires only SSID and hides credentials", async () => {
    const { def, onCreate } = renderModal();
    await goToParamsStep();

    const securitySelect = document.getElementById(
      "param-securityType"
    ) as HTMLSelectElement;
    fireEvent.change(securitySelect, { target: { value: "open" } });

    expect(document.getElementById("param-username")).toBeNull();
    expect(document.getElementById("param-password")).toBeNull();

    const nextButton = () =>
      screen.getByText("Next").closest("button") as HTMLButtonElement;
    expect(nextButton().disabled).toBe(true);

    fireEvent.change(document.getElementById("param-ssid")!, {
      target: { value: "GuestWiFi" },
    });
    expect(nextButton().disabled).toBe(false);
    fireEvent.click(screen.getByText("Next"));

    expect(screen.queryByText("Username:")).toBeNull();
    expect(screen.queryByText("Password:")).toBeNull();
    fireEvent.click(screen.getByText("Create").closest("button") as HTMLButtonElement);

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledTimes(1);
    });
    expect(onCreate).toHaveBeenCalledWith(
      ["robot-a"],
      [],
      def,
      {
        securityType: "open",
        ssid: "GuestWiFi",
        username: "",
        password: "",
      }
    );
  });
});
