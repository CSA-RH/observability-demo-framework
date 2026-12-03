import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminPage from './AdminPage';
import { eventBus, USERS_UPDATED_EVENT } from '../services/EventBus';

const API = 'https://obs-orchestrator.apps.example.com';
const USERS_URL = `${API}/api/v1/users`;

vi.mock('@react-keycloak/web', () => ({
    useKeycloak: () => ({
        keycloak: { token: 't', authenticated: true, tokenParsed: { preferred_username: 'admin' } },
        initialized: true,
    }),
}));

const loading = vi.hoisted(() => ({ showLoading: vi.fn(), hideLoading: vi.fn() }));
vi.mock('../context/LoadingContext', () => ({ useLoading: () => loading }));

const jsonResponse = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
});

// Routes requests by "METHOD url"; unknown routes fail the test loudly.
function stubApi(routes) {
    const fetchMock = vi.fn(async (url, options = {}) => {
        const key = `${options.method || 'GET'} ${url}`;
        const handler = routes[key];
        if (!handler) throw new Error(`Unexpected request: ${key}`);
        return typeof handler === 'function' ? handler(url, options) : handler;
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

const callsTo = (fetchMock, method, url) =>
    fetchMock.mock.calls.filter(([u, o = {}]) => u === url && (o.method || 'GET') === method);

const addUserRow = () => screen.getByPlaceholderText('User (min. 3 chars)').closest('tr');

async function typeAndAdd(user, username) {
    await user.type(screen.getByPlaceholderText('User (min. 3 chars)'), username);
    await user.click(within(addUserRow()).getByRole('button', { name: '+' }));
}

describe('AdminPage', () => {
    let user;

    beforeEach(() => {
        document.body.innerHTML = '<div id="modal-root"></div>';
        user = userEvent.setup();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        loading.showLoading.mockClear();
        loading.hideLoading.mockClear();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    describe('user list', () => {
        it('fetches the users with the bearer token and lists them', async () => {
            const fetchMock = stubApi({
                [`GET ${USERS_URL}`]: jsonResponse(200, [
                    { username: 'alice', password: 'p1' },
                    { username: 'bob', password: 'p2' },
                ]),
            });
            render(<AdminPage />);

            expect(await screen.findByText('alice')).toBeInTheDocument();
            expect(screen.getByText('bob')).toBeInTheDocument();
            const [url, options] = fetchMock.mock.calls[0];
            expect(url).toBe(USERS_URL);
            expect(options.method).toBe('GET');
            expect(options.headers.Authorization).toBe('Bearer t');
        });

        it('shows an error when the list request fails', async () => {
            stubApi({ [`GET ${USERS_URL}`]: jsonResponse(500, {}) });
            render(<AdminPage />);
            expect(await screen.findByRole('alert')).toHaveTextContent('Error fetching users[500]');
        });

        it('renders the technology mapping and the names pool', () => {
            stubApi({ [`GET ${USERS_URL}`]: jsonResponse(200, []) });
            render(<AdminPage />);
            expect(screen.getByText('obs-client-dotnet:latest')).toBeInTheDocument();
            expect(screen.getByText('waiter')).toBeInTheDocument();
            expect(screen.getByText('van-nistelrooy')).toBeInTheDocument();
        });
    });

    describe('create user', () => {
        it.each([
            ['ab', 'Username must be at least 3 characters.'],
            ['Bad_Name', 'Username must be a valid DNS label'],
            ['admin', 'Username admin is reserved.'],
        ])('rejects invalid username %s without opening the modal', async (name, message) => {
            stubApi({ [`GET ${USERS_URL}`]: jsonResponse(200, []) });
            render(<AdminPage />);
            await typeAndAdd(user, name);
            expect(screen.getByRole('alert')).toHaveTextContent(message);
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        });

        it('rejects a username that already exists', async () => {
            stubApi({ [`GET ${USERS_URL}`]: jsonResponse(200, [{ username: 'alice', password: 'p' }]) });
            render(<AdminPage />);
            await screen.findByText('alice');
            await typeAndAdd(user, 'alice');
            expect(screen.getByRole('alert')).toHaveTextContent('user alice already exists.');
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        });

        it('cancelling the confirmation sends nothing', async () => {
            const fetchMock = stubApi({ [`GET ${USERS_URL}`]: jsonResponse(200, []) });
            render(<AdminPage />);
            await typeAndAdd(user, 'carol');
            expect(screen.getByRole('dialog')).toHaveTextContent('create a new user named "carol"');
            await user.click(screen.getByRole('button', { name: 'Cancel' }));
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
            expect(callsTo(fetchMock, 'POST', USERS_URL)).toHaveLength(0);
        });

        it('POSTs the user, polls the 202 operation, refreshes the list and notifies', async () => {
            let listed = [];
            const fetchMock = stubApi({
                [`GET ${USERS_URL}`]: () => jsonResponse(200, listed),
                [`POST ${USERS_URL}`]: () => {
                    listed = [{ username: 'carol', password: 'secret' }];
                    return jsonResponse(202, { operationId: 'op-1' });
                },
                [`GET ${API}/api/v1/operations/op-1`]: jsonResponse(200, {
                    status: 'succeeded',
                    metadata: { message: 'User ready' },
                }),
            });
            const onUsersUpdated = vi.fn();
            eventBus.addEventListener(USERS_UPDATED_EVENT, onUsersUpdated);

            render(<AdminPage />);
            await typeAndAdd(user, 'carol');
            await user.click(screen.getByRole('button', { name: 'Create User' }));

            expect(await screen.findByText('carol')).toBeInTheDocument();
            const [[, post]] = callsTo(fetchMock, 'POST', USERS_URL);
            expect(post.headers).toMatchObject({ Authorization: 'Bearer t', 'Content-Type': 'application/json' });
            const body = JSON.parse(post.body);
            expect(body.username).toBe('carol');
            expect(body.password).toMatch(/^[A-Za-z0-9]{16}$/);

            const [[, poll]] = callsTo(fetchMock, 'GET', `${API}/api/v1/operations/op-1`);
            expect(poll.headers.Authorization).toBe('Bearer t');
            expect(loading.showLoading).toHaveBeenCalledWith('Submitting user creation...');
            expect(loading.showLoading).toHaveBeenCalledWith('Completed: User ready');
            await waitFor(() => expect(onUsersUpdated).toHaveBeenCalledTimes(1));
            expect(loading.hideLoading).toHaveBeenCalled();
            expect(screen.getByPlaceholderText('User (min. 3 chars)')).toHaveValue('');
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            eventBus.removeEventListener(USERS_UPDATED_EVENT, onUsersUpdated);
        });

        it('shows the API message of a 409 and does not notify', async () => {
            stubApi({
                [`GET ${USERS_URL}`]: jsonResponse(200, []),
                [`POST ${USERS_URL}`]: jsonResponse(409, { message: 'User carol already exists' }),
            });
            const onUsersUpdated = vi.fn();
            eventBus.addEventListener(USERS_UPDATED_EVENT, onUsersUpdated);

            render(<AdminPage />);
            await typeAndAdd(user, 'carol');
            await user.click(screen.getByRole('button', { name: 'Create User' }));

            expect(await screen.findByRole('alert')).toHaveTextContent('User carol already exists');
            expect(onUsersUpdated).not.toHaveBeenCalled();
            expect(loading.hideLoading).toHaveBeenCalled();
            eventBus.removeEventListener(USERS_UPDATED_EVENT, onUsersUpdated);
        });

        it('falls back to the status code when the error body is not JSON', async () => {
            stubApi({
                [`GET ${USERS_URL}`]: jsonResponse(200, []),
                [`POST ${USERS_URL}`]: { status: 500, ok: false, json: async () => { throw new SyntaxError('x'); } },
            });
            render(<AdminPage />);
            await typeAndAdd(user, 'carol');
            await user.click(screen.getByRole('button', { name: 'Create User' }));
            expect(await screen.findByRole('alert')).toHaveTextContent('Error creating user carol[500]');
        });

        it('shows the error of a failed operation', async () => {
            stubApi({
                [`GET ${USERS_URL}`]: jsonResponse(200, []),
                [`POST ${USERS_URL}`]: jsonResponse(202, { operationId: 'op-2' }),
                [`GET ${API}/api/v1/operations/op-2`]: jsonResponse(200, { status: 'failed', error: 'Quota exceeded' }),
            });
            render(<AdminPage />);
            await typeAndAdd(user, 'carol');
            await user.click(screen.getByRole('button', { name: 'Create User' }));
            expect(await screen.findByRole('alert')).toHaveTextContent('Quota exceeded');
        });
    });

    describe('delete user', () => {
        it('confirms, DELETEs the user, polls the operation, refreshes and notifies', async () => {
            let listed = [{ username: 'alice', password: 'p' }];
            const fetchMock = stubApi({
                [`GET ${USERS_URL}`]: () => jsonResponse(200, listed),
                [`DELETE ${USERS_URL}/alice`]: () => {
                    listed = [];
                    return jsonResponse(202, { operationId: 'op-3' });
                },
                [`GET ${API}/api/v1/operations/op-3`]: jsonResponse(200, { status: 'succeeded' }),
            });
            const onUsersUpdated = vi.fn();
            eventBus.addEventListener(USERS_UPDATED_EVENT, onUsersUpdated);

            render(<AdminPage />);
            const row = (await screen.findByText('alice')).closest('tr');
            await user.click(within(row).getByRole('button', { name: '×' }));
            expect(screen.getByRole('dialog')).toHaveTextContent('permanently delete user "alice"');
            await user.click(screen.getByRole('button', { name: 'Delete User' }));

            await waitFor(() => expect(screen.queryByText('alice')).not.toBeInTheDocument());
            const [[, del]] = callsTo(fetchMock, 'DELETE', `${USERS_URL}/alice`);
            expect(del.headers.Authorization).toBe('Bearer t');
            expect(JSON.parse(del.body)).toEqual({ username: 'alice' });
            expect(loading.showLoading).toHaveBeenCalledWith('Submitting user deletion...');
            await waitFor(() => expect(onUsersUpdated).toHaveBeenCalledTimes(1));
            eventBus.removeEventListener(USERS_UPDATED_EVENT, onUsersUpdated);
        });

        it('shows an error and keeps the list when the deletion is rejected', async () => {
            const fetchMock = stubApi({
                [`GET ${USERS_URL}`]: jsonResponse(200, [{ username: 'alice', password: 'p' }]),
                [`DELETE ${USERS_URL}/alice`]: jsonResponse(403, { message: 'Forbidden' }),
            });
            const onUsersUpdated = vi.fn();
            eventBus.addEventListener(USERS_UPDATED_EVENT, onUsersUpdated);

            render(<AdminPage />);
            const row = (await screen.findByText('alice')).closest('tr');
            await user.click(within(row).getByRole('button', { name: '×' }));
            await user.click(screen.getByRole('button', { name: 'Delete User' }));

            expect(await screen.findByRole('alert')).toHaveTextContent('Error deleting user alice[403]');
            expect(screen.getByText('alice')).toBeInTheDocument();
            expect(onUsersUpdated).not.toHaveBeenCalled();
            expect(callsTo(fetchMock, 'GET', USERS_URL)).toHaveLength(1);
            eventBus.removeEventListener(USERS_UPDATED_EVENT, onUsersUpdated);
        });
    });
});
