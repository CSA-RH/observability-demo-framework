import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AgentInfo from './AgentInfo';
import { setGlobalRootConsole, setGlobalUserNamespacePrefix } from '../ApiHelper';

const API = 'https://obs-orchestrator.apps.example.com';
const METRICS_URL = `${API}/api/v1/users/alice/simulation/metrics`;
const ALERTS_URL = `${API}/api/v1/users/alice/simulation/alerts`;

vi.mock('@react-keycloak/web', () => ({
    useKeycloak: () => ({
        keycloak: { token: 't', authenticated: true, tokenParsed: { preferred_username: 'alice' } },
        initialized: true,
    }),
}));

const notify = vi.hoisted(() => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock('../services/NotificationService', () => notify);

const jsonResponse = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
});

const makeAgent = (overrides = {}) => ({
    id: 'cook-koke',
    dns: 'cook-koke.obs-alice.svc',
    metrics: [
        { name: 'orders_total', type: 'counter', value: '3' },
        {
            name: 'temperature',
            type: 'gauge',
            value: '20',
            alerts: [{ id: 'a1', severity: 'Warning', definition: { expression: '>', value: '90' } }],
        },
    ],
    ...overrides,
});

const USER = { username: 'alice' };

function renderAgentInfo(props = {}) {
    const onAgentUpdated = vi.fn();
    const agent = props.agent === undefined ? makeAgent() : props.agent;
    const utils = render(
        <AgentInfo agent={agent} user={USER} monitoringType="coo" onAgentUpdated={onAgentUpdated} {...props} />,
    );
    return { ...utils, agent, onAgentUpdated };
}

const metricRow = (name) => screen.getByRole('link', { name }).closest('tr');
const lastRequest = (fetchMock) => {
    const [url, options] = fetchMock.mock.calls.at(-1);
    return { url, ...options, json: options.body ? JSON.parse(options.body) : undefined };
};

describe('AgentInfo', () => {
    let user;
    let fetchMock;

    beforeEach(() => {
        user = userEvent.setup();
        fetchMock = vi.fn(async () => jsonResponse(200, {}));
        vi.stubGlobal('fetch', fetchMock);
        notify.notifySuccess.mockClear();
        notify.notifyError.mockClear();
        vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        setGlobalRootConsole('N/A');
        setGlobalUserNamespacePrefix('');
    });

    describe('rendering', () => {
        it('shows a placeholder when no agent is selected', () => {
            renderAgentInfo({ agent: null });
            expect(screen.getByText('No agent selected')).toBeInTheDocument();
        });

        it('lists the agent metrics, their values and alerts', () => {
            renderAgentInfo();
            expect(screen.getByRole('heading', { name: 'cook-koke metrics' })).toBeInTheDocument();
            expect(within(metricRow('orders_total')).getByText('counter')).toBeInTheDocument();
            expect(within(metricRow('orders_total')).getByRole('textbox')).toHaveValue('3');
            const tempRow = metricRow('temperature');
            expect(within(tempRow).getByRole('textbox')).toHaveValue('20');
            expect(within(tempRow).getByText('[Warning]')).toBeInTheDocument();
            expect(within(tempRow).getByText('90')).toBeInTheDocument();
        });

        it('builds COO Observe links to the per-user Prometheus', () => {
            setGlobalUserNamespacePrefix('obs-');
            renderAgentInfo();
            expect(screen.getByRole('link', { name: 'orders_total' })).toHaveAttribute(
                'href',
                'https://prometheus-alice-obs-alice.apps.example.com/query?g0.expr=orders_total%7Bjob%3D"cook-koke"%7D&g0.tab=graph',
            );
        });

        it('builds user-workload Observe links to the console query browser', () => {
            setGlobalRootConsole('https://console.example.com');
            renderAgentInfo({ monitoringType: 'user-workload' });
            expect(screen.getByRole('link', { name: 'temperature' })).toHaveAttribute(
                'href',
                'https://console.example.com/monitoring/query-browser?query0=temperature%7Bjob%3D"cook-koke"%7D',
            );
        });
    });

    describe('create metric', () => {
        async function fillNewMetric(name, value) {
            if (name) await user.type(screen.getByPlaceholderText('Metric Name'), name);
            if (value) await user.type(screen.getByPlaceholderText('Value'), value);
            await user.click(screen.getByRole('button', { name: 'Add Metric' }));
        }

        it('POSTs the new metric with the agent id and dns', async () => {
            const { onAgentUpdated } = renderAgentInfo();
            await fillNewMetric('queue_size', '7');

            const req = lastRequest(fetchMock);
            expect(req.url).toBe(METRICS_URL);
            expect(req.method).toBe('POST');
            expect(req.headers).toMatchObject({ Authorization: 'Bearer t', 'Content-Type': 'application/json' });
            expect(req.json).toEqual({
                id: 'cook-koke',
                dns: 'cook-koke.obs-alice.svc',
                metric: { name: 'queue_size', type: 'gauge', value: '7' },
            });
            expect(screen.getByRole('link', { name: 'queue_size' })).toBeInTheDocument();
            expect(onAgentUpdated).toHaveBeenCalledTimes(1);
            expect(onAgentUpdated.mock.calls[0][0].metrics.map((m) => m.name)).toEqual([
                'orders_total', 'temperature', 'queue_size',
            ]);
            expect(screen.getByPlaceholderText('Metric Name')).toHaveValue('');
            await waitFor(() => expect(notify.notifySuccess).toHaveBeenCalledWith('Metric saved.'));
        });

        it.each([
            ['', '1', 'Metric name cannot be empty.'],
            ['orders_total', '1', 'Metric name must be unique within the agent.'],
            ['queue_size', '', 'Metric value cannot be empty.'],
            ['9lives', '1', 'Metric name not valid.'],
        ])('rejects name "%s" / value "%s"', async (name, value, message) => {
            const { onAgentUpdated } = renderAgentInfo();
            await fillNewMetric(name, value);
            expect(screen.getByRole('alert')).toHaveTextContent(message);
            expect(fetchMock).not.toHaveBeenCalled();
            expect(onAgentUpdated).not.toHaveBeenCalled();
        });

        it('notifies the API error message when the save fails', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse(422, { message: 'Invalid metric' }));
            renderAgentInfo();
            await fillNewMetric('queue_size', '7');
            await waitFor(() => expect(notify.notifyError).toHaveBeenCalledTimes(1));
            expect(notify.notifyError.mock.calls[0][0]).toContain('Invalid metric');
            expect(notify.notifySuccess).not.toHaveBeenCalled();
        });
    });

    describe('update metric', () => {
        it('PUTs the edited metric value', async () => {
            const { onAgentUpdated } = renderAgentInfo();
            const row = metricRow('orders_total');
            await user.clear(within(row).getByRole('textbox'));
            await user.type(within(row).getByRole('textbox'), '42');
            await user.click(within(row).getByRole('button', { name: 'Update' }));

            const req = lastRequest(fetchMock);
            expect(req.url).toBe(METRICS_URL);
            expect(req.method).toBe('PUT');
            expect(req.headers.Authorization).toBe('Bearer t');
            expect(req.json).toEqual({
                id: 'cook-koke',
                dns: 'cook-koke.obs-alice.svc',
                metric: { name: 'orders_total', type: 'counter', value: '42' },
            });
            expect(onAgentUpdated).toHaveBeenCalledTimes(1);
        });

        it('rejects an empty value', async () => {
            renderAgentInfo();
            const row = metricRow('orders_total');
            await user.clear(within(row).getByRole('textbox'));
            await user.click(within(row).getByRole('button', { name: 'Update' }));
            expect(screen.getByRole('alert')).toHaveTextContent('Metric value cannot be empty.');
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });

    describe('metric alerts', () => {
        it('offers only the operators not used yet and POSTs the new alert', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse(200, { id: 'a2', name: 'TemperatureLow' }));
            const { onAgentUpdated } = renderAgentInfo();
            await user.click(within(metricRow('temperature')).getByRole('button', { name: '+' }));

            expect(screen.getByRole('heading', { name: 'Define alert' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: '≥' })).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: '>' })).not.toBeInTheDocument();

            await user.type(screen.getByPlaceholderText('Threshold'), '10');
            await user.click(screen.getByRole('button', { name: 'Error' }));
            await user.click(screen.getByRole('button', { name: 'Submit' }));

            await waitFor(() => expect(onAgentUpdated).toHaveBeenCalledTimes(1));
            const req = lastRequest(fetchMock);
            expect(req.url).toBe(ALERTS_URL);
            expect(req.method).toBe('POST');
            expect(req.headers.Authorization).toBe('Bearer t');
            expect(req.json).toEqual({
                scope: 'metricAgent',
                severity: 'Error',
                definition: { agent: 'cook-koke', metric: 'temperature', expression: '<', value: '10' },
            });
            expect(req.json).not.toHaveProperty('observabilityStack');

            const updated = onAgentUpdated.mock.calls[0][0].metrics.find((m) => m.name === 'temperature');
            expect(updated.alerts.at(-1)).toMatchObject({ id: 'a2', name: 'TemperatureLow', severity: 'Error' });
            expect(notify.notifySuccess).toHaveBeenCalledWith('Alert saved.');
            expect(screen.queryByRole('heading', { name: 'Define alert' })).not.toBeInTheDocument();
        });

        it('hides the add-alert button once every operator is used', () => {
            const alerts = ['<', '≤', '=', '≠', '≥', '>'].map((op, i) => ({
                id: `a${i}`, severity: 'Information', definition: { expression: op, value: '1' },
            }));
            renderAgentInfo({ agent: makeAgent({ metrics: [{ name: 'full', value: '1', alerts }] }) });
            expect(within(metricRow('full')).queryByRole('button', { name: '+' })).not.toBeInTheDocument();
        });

        it('cancel closes the alert editor without sending anything', async () => {
            renderAgentInfo();
            await user.click(within(metricRow('orders_total')).getByRole('button', { name: '+' }));
            await user.click(screen.getByRole('button', { name: 'Cancel' }));
            expect(screen.queryByRole('heading', { name: 'Define alert' })).not.toBeInTheDocument();
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('reports a rejected alert and keeps the editor open', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse(404, { message: 'Simulation not found' }));
            const { onAgentUpdated } = renderAgentInfo();
            await user.click(within(metricRow('orders_total')).getByRole('button', { name: '+' }));
            await user.type(screen.getByPlaceholderText('Threshold'), '5');
            await user.click(screen.getByRole('button', { name: 'Submit' }));

            await waitFor(() => expect(notify.notifyError).toHaveBeenCalledWith('Error saving alert. Simulation not found'));
            expect(onAgentUpdated).not.toHaveBeenCalled();
            expect(screen.getByRole('heading', { name: 'Define alert' })).toBeInTheDocument();
            expect(within(metricRow('orders_total')).queryByText('[Information]')).not.toBeInTheDocument();
        });

        it('DELETEs an alert by id and notifies success', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse(200, null));
            const { onAgentUpdated } = renderAgentInfo();
            await user.click(within(metricRow('temperature')).getByRole('button', { name: '×' }));

            await waitFor(() => expect(onAgentUpdated).toHaveBeenCalledTimes(1));
            const req = lastRequest(fetchMock);
            expect(req.url).toBe(`${ALERTS_URL}/a1`);
            expect(req.method).toBe('DELETE');
            expect(req.headers.Authorization).toBe('Bearer t');
            expect(notify.notifySuccess).toHaveBeenCalledWith('Alert deleted.');
            expect(notify.notifyError).not.toHaveBeenCalled();
            expect(onAgentUpdated.mock.calls[0][0].metrics[1].alerts).toEqual([]);
        });

        it('reports a failed alert deletion as an error', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse(400, { message: 'Error deleting OpenShift alert resource. ' }));
            renderAgentInfo();
            await user.click(within(metricRow('temperature')).getByRole('button', { name: '×' }));

            await waitFor(() => expect(notify.notifyError).toHaveBeenCalledTimes(1));
            expect(notify.notifyError.mock.calls[0][0]).toContain('Error deleting OpenShift alert resource.');
            expect(notify.notifySuccess).not.toHaveBeenCalled();
        });
    });
});
