// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentFeature, ProviderSnapshotEntry } from "@ait/protocol/agent-types";
import type { BotAgentConfig, BotPermissions } from "@ait/protocol/bot/types";
import { BotAgentConfigs } from "./bot-agent-configs";

const { listProviderFeatures } = vi.hoisted(() => ({
  listProviderFeatures: vi.fn(),
}));

vi.mock("@/runtime/host-runtime", () => ({
  useHostRuntimeClient: () => ({ listProviderFeatures }),
}));
vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("./styles", () => ({ botStyles: {} }));
vi.mock("@/components/ui/select-field", () => ({
  SelectField: ({
    value,
    selectedDisplay,
    options,
    onChange,
    testID,
  }: {
    value: string;
    selectedDisplay?: { label: string };
    options: { id: string; label: string }[];
    onChange: (value: string) => void;
    testID: string;
  }) => (
    <select
      data-testid={testID}
      data-selected-label={selectedDisplay?.label ?? ""}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option, index) => (
        <option key={`${option.id}:${index}`} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onPress,
    disabled,
    testID,
  }: {
    children: React.ReactNode;
    onPress?: () => void;
    disabled?: boolean;
    testID?: string;
  }) => (
    <button data-testid={testID} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("@/components/ui/switch", () => ({
  Switch: ({
    value,
    disabled,
    testID,
    onValueChange,
  }: {
    value: boolean;
    disabled?: boolean;
    testID?: string;
    onValueChange?: (value: boolean) => void;
  }) => (
    <button
      role="switch"
      data-testid={testID}
      aria-checked={value}
      disabled={disabled}
      onClick={() => onValueChange?.(!value)}
    />
  ),
}));
vi.mock("@/components/settings", () => ({
  SettingsRow: ({ children, label }: { children: React.ReactNode; label: string }) => (
    <div>
      <span>{label}</span>
      {children}
    </div>
  ),
}));

const providers: ProviderSnapshotEntry[] = [
  {
    provider: "omp",
    label: "Oh My Pi",
    status: "ready",
    enabled: true,
    modes: [{ id: "auto", label: "Auto" }],
    models: [
      {
        provider: "omp",
        id: "test/model",
        label: "Test Model",
        isDefault: true,
        thinkingOptions: [],
      },
    ],
  },
];

const savedConfig: BotAgentConfig = {
  provider: "omp",
  model: "test/model",
  modeId: "auto",
  thinkingOptionId: null,
  featureValues: { "modelRole.task": "test/model:high" },
};

const compactRoleFeature: AgentFeature = {
  type: "select",
  id: "modelRole.task",
  label: "Task",
  value: "native",
  options: [
    { id: "native", label: "Provider default" },
    { id: "test/model", label: "Test Model", metadata: { efforts: ["low", "high"] } },
  ],
};

let queryClient: QueryClient;

function renderConfigs(agentConfigs: BotAgentConfig[], onChange = vi.fn()) {
  const value: BotPermissions = {
    groups: ["observe", "agents"],
    modes: {},
    agentConfigs,
  };
  render(
    <QueryClientProvider client={queryClient}>
      <BotAgentConfigs
        host={{ serverId: "host", cwd: "/repo" }}
        providers={providers}
        value={value}
        onChange={onChange}
        disabled={false}
        unattended={() => false}
      />
    </QueryClientProvider>,
  );
  return { onChange };
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  listProviderFeatures.mockReset();
  listProviderFeatures.mockResolvedValue({ features: [compactRoleFeature] });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
});

it("keeps a saved role effort selectable and saveable without changes", async () => {
  const { onChange } = renderConfigs([savedConfig]);

  fireEvent.click(screen.getByTestId("bot-agent-edit-0"));
  const select = (await screen.findByTestId(
    "bot-agent-feature-modelRole.task",
  )) as HTMLSelectElement;

  expect(select.value).toBe("test/model:high");
  expect(select.getAttribute("data-selected-label")).toBe("Test Model (high)");
  await waitFor(() =>
    expect(screen.getByTestId("bot-agent-save")).toHaveProperty("disabled", false),
  );

  fireEvent.click(screen.getByTestId("bot-agent-save"));
  expect(onChange).toHaveBeenCalledWith([savedConfig]);
});

it("submits the full model:effort value after switching to another effort", async () => {
  const { onChange } = renderConfigs([savedConfig]);

  fireEvent.click(screen.getByTestId("bot-agent-edit-0"));
  const select = (await screen.findByTestId(
    "bot-agent-feature-modelRole.task",
  )) as HTMLSelectElement;
  fireEvent.change(select, { target: { value: "test/model:low" } });

  await waitFor(() =>
    expect(screen.getByTestId("bot-agent-save")).toHaveProperty("disabled", false),
  );
  fireEvent.click(screen.getByTestId("bot-agent-save"));

  expect(onChange).toHaveBeenCalledWith([
    {
      ...savedConfig,
      featureValues: { "modelRole.task": "test/model:low" },
    },
  ]);
});

it("does not duplicate effort options already expanded by an older daemon", async () => {
  listProviderFeatures.mockResolvedValueOnce({
    features: [
      {
        ...compactRoleFeature,
        options: [
          { id: "native", label: "Provider default" },
          { id: "test/model", label: "Test Model", metadata: { efforts: ["low", "high"] } },
          { id: "test/model:low", label: "Test Model (low)" },
          { id: "test/model:high", label: "Test Model (high)" },
        ],
      },
    ],
  });

  renderConfigs([savedConfig]);
  fireEvent.click(screen.getByTestId("bot-agent-edit-0"));
  const select = (await screen.findByTestId(
    "bot-agent-feature-modelRole.task",
  )) as HTMLSelectElement;

  const optionIds = Array.from(select.querySelectorAll("option")).map((option) => option.value);
  expect(optionIds).toEqual(["native", "test/model", "test/model:low", "test/model:high"]);
});
