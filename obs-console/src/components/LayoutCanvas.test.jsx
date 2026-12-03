import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import LayoutCanvas from './LayoutCanvas';

// jsdom has no canvas, so `cytoscape` is replaced by a small fake that keeps the elements in an
// array, records the listeners the component registers and lets the test fire them.
const fake = vi.hoisted(() => {
    const state = { instances: [] };

    function makeElement(cy, def) {
        const el = {
            group: def.group,
            _data: { ...def.data },
            position: def.position,
            selected: false,
            grabbable: true,
            data: () => el._data,
            id: () => el._data.id,
            isNode: () => def.group === 'nodes',
            isEdge: () => def.group === 'edges',
            select: vi.fn(() => { el.selected = true; }),
            unselect: vi.fn(() => { el.selected = false; }),
            remove: vi.fn(() => { cy._elements = cy._elements.filter((e) => e !== el); }),
            removeStyle: vi.fn(),
            style: vi.fn(),
        };
        return el;
    }

    function collection(cy, items) {
        return {
            length: items.length,
            items,
            forEach: (fn) => items.forEach(fn),
            map: (fn) => items.map(fn),
            unselect: () => items.forEach((e) => e.unselect()),
            remove: () => { cy._elements = cy._elements.filter((e) => !items.includes(e)); },
            grabify: vi.fn(() => items.forEach((e) => { e.grabbable = true; })),
            ungrabify: vi.fn(() => items.forEach((e) => { e.grabbable = false; })),
        };
    }

    function cytoscape(options) {
        const cy = {
            options,
            _elements: [],
            listeners: [],
            on: vi.fn((event, selectorOrHandler, maybeHandler) => {
                const [selector, handler] = maybeHandler ? [selectorOrHandler, maybeHandler] : [null, selectorOrHandler];
                cy.listeners.push({ event, selector, handler });
            }),
            add: vi.fn((def) => {
                const el = makeElement(cy, def);
                cy._elements.push(el);
                return el;
            }),
            elements: () => collection(cy, [...cy._elements]),
            nodes: () => collection(cy, cy._elements.filter((e) => e.isNode())),
            edges: (selector) => {
                const edges = cy._elements.filter((e) => e.isEdge());
                const match = selector && /\[id = "(.*)"\]/.exec(selector);
                return collection(cy, match ? edges.filter((e) => e.id() === match[1]) : edges);
            },
            getElementById: (id) => cy._elements.find((e) => e.id() === id),
            destroy: vi.fn(),
            // Fires `event` like Cytoscape: listeners on the core run in registration order; a
            // delegated listener ('node'/'edge') only runs when the target matches it.
            emit(event, target = cy, extra = {}) {
                const evt = { target, cy, ...extra };
                cy.listeners
                    .filter((l) => l.event === event)
                    .filter((l) => !l.selector
                        || (l.selector === 'node' && target !== cy && target.isNode())
                        || (l.selector === 'edge' && target !== cy && target.isEdge()))
                    .forEach((l) => l.handler(evt));
            },
            node: (id) => cy._elements.find((e) => e.isNode() && e.id() === id),
        };
        state.instances.push(cy);
        return cy;
    }

    return { state, cytoscape };
});

vi.mock('cytoscape', () => ({ default: fake.cytoscape }));

const LAYOUT = [
    { group: 'nodes', data: { id: 'customer-duda', styleType: 'customer' }, position: { x: 10, y: 20 } },
    { group: 'nodes', data: { id: 'waiter-isco', styleType: 'waiter' }, position: { x: 30, y: 40 } },
    { group: 'edges', data: { id: 'edge_customer-duda_waiter-isco', source: 'customer-duda', target: 'waiter-isco' } },
];

function renderCanvas(props = {}) {
    const callbacks = { onLayoutChanged: vi.fn(), onNodeSelected: vi.fn() };
    const allProps = { readOnly: false, layout: [], nodeType: 'customer', ...callbacks, ...props };
    const utils = render(<LayoutCanvas {...allProps} />);
    const cy = fake.state.instances.at(-1);
    return {
        ...utils,
        ...callbacks,
        cy,
        rerender: (newProps) => utils.rerender(<LayoutCanvas {...allProps} {...newProps} />),
    };
}

const idsOf = (collection) => collection.map((e) => e.id());

describe('LayoutCanvas', () => {
    beforeEach(() => {
        fake.state.instances.length = 0;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('creates a single Cytoscape instance in its container and registers its listeners', () => {
        const { cy, container, unmount } = renderCanvas();
        expect(fake.state.instances).toHaveLength(1);
        expect(cy.options.container).toBe(container.firstChild);
        expect(cy.options).toMatchObject({ userZoomingEnabled: false, userPanningEnabled: false, boxSelectionEnabled: false });
        expect(cy.listeners.map((l) => `${l.event}:${l.selector ?? '*'}`)).toEqual([
            'add:node', 'cxttap:node', 'cxttap:edge', 'cxttap:*', 'tap:*', 'tap:node',
        ]);
        unmount();
        expect(cy.destroy).toHaveBeenCalledTimes(1);
    });

    it('loads the given layout (nodes with positions, then edges)', () => {
        const { cy } = renderCanvas({ layout: LAYOUT });
        expect(idsOf(cy.elements())).toEqual(['customer-duda', 'waiter-isco', 'edge_customer-duda_waiter-isco']);
        expect(cy.node('waiter-isco').position).toEqual({ x: 30, y: 40 });
    });

    it('replaces the elements when the layout prop changes', () => {
        const { cy, rerender } = renderCanvas({ layout: LAYOUT });
        rerender({ layout: [LAYOUT[0]] });
        expect(idsOf(cy.elements())).toEqual(['customer-duda']);
        rerender({ layout: [] });
        expect(cy.elements().length).toBe(0);
    });

    describe('editing', () => {
        it('tapping the background adds a node of the selected type', () => {
            vi.spyOn(Math, 'random').mockReturnValue(0); // first name of the pool: "duda"
            const { cy, onLayoutChanged, rerender } = renderCanvas({ nodeType: 'cook' });

            cy.emit('tap', cy, { position: { x: 5, y: 6 } });
            expect(cy.add).toHaveBeenLastCalledWith({
                group: 'nodes',
                data: { id: 'cook-duda', styleType: 'cook' },
                position: { x: 5, y: 6 },
            });
            expect(onLayoutChanged).toHaveBeenCalledTimes(1);
            expect(idsOf(onLayoutChanged.mock.calls[0][0])).toEqual(['cook-duda']);

            // The node type is read when tapping, and names are not reused.
            rerender({ nodeType: 'waiter' });
            cy.emit('tap', cy, { position: { x: 7, y: 8 } });
            expect(cy.add.mock.lastCall[0].data).toEqual({ id: 'waiter-sandro', styleType: 'waiter' });
        });

        it('clears the selection when a node is added', () => {
            const { cy, onNodeSelected } = renderCanvas({ layout: LAYOUT });
            cy.emit('add', cy.node('customer-duda'));
            expect(onNodeSelected).toHaveBeenCalledWith(null);
        });

        it('tapping two nodes connects them with an edge once', () => {
            const { cy, onLayoutChanged } = renderCanvas({ layout: LAYOUT.slice(0, 2) });
            const [a, b] = [cy.node('customer-duda'), cy.node('waiter-isco')];

            cy.emit('tap', a);
            expect(onLayoutChanged).not.toHaveBeenCalled();
            cy.emit('tap', b);

            expect(cy.add).toHaveBeenLastCalledWith({
                group: 'edges',
                data: { id: 'edge_customer-duda_waiter-isco', source: 'customer-duda', target: 'waiter-isco' },
            });
            expect(b.unselect).toHaveBeenCalled();
            expect(onLayoutChanged).toHaveBeenCalledTimes(1);
            expect(idsOf(onLayoutChanged.mock.calls[0][0])).toContain('edge_customer-duda_waiter-isco');

            // Same pair again: no duplicate edge.
            cy.emit('tap', a);
            cy.emit('tap', b);
            expect(cy.edges().length).toBe(1);
            expect(onLayoutChanged).toHaveBeenCalledTimes(1);
        });

        it('tapping a node does not add a new node', () => {
            const { cy } = renderCanvas({ layout: LAYOUT.slice(0, 1) });
            cy.add.mockClear();
            cy.emit('tap', cy.node('customer-duda'), { position: { x: 1, y: 1 } });
            expect(cy.add).not.toHaveBeenCalled();
        });

        it('right-clicking a node or an edge removes it and clears the selection', () => {
            const { cy, onLayoutChanged, onNodeSelected } = renderCanvas({ layout: LAYOUT });

            cy.emit('cxttap', cy.getElementById('edge_customer-duda_waiter-isco'));
            expect(idsOf(onLayoutChanged.mock.lastCall[0])).toEqual(['customer-duda', 'waiter-isco']);

            cy.emit('cxttap', cy.node('waiter-isco'));
            expect(idsOf(onLayoutChanged.mock.lastCall[0])).toEqual(['customer-duda']);
            expect(onNodeSelected).toHaveBeenLastCalledWith(null);
        });

        it('right-clicking the background clears the selection and the pending connection', () => {
            const { cy, onNodeSelected, onLayoutChanged } = renderCanvas({ layout: LAYOUT.slice(0, 2) });
            cy.emit('tap', cy.node('customer-duda'));
            cy.emit('cxttap', cy);
            expect(onNodeSelected).toHaveBeenLastCalledWith(null);

            // The first tap was discarded, so one more tap does not create an edge.
            cy.emit('tap', cy.node('waiter-isco'));
            expect(cy.edges().length).toBe(0);
            expect(onLayoutChanged).not.toHaveBeenCalled();
        });
    });

    describe('read-only mode', () => {
        it('locks the nodes and reports the tapped node instead of editing', () => {
            const { cy, onNodeSelected, onLayoutChanged } = renderCanvas({ layout: LAYOUT, readOnly: true });
            expect(cy.elements().items.filter((e) => e.isNode()).every((n) => !n.grabbable)).toBe(true);

            cy.emit('tap', cy.node('waiter-isco'));
            expect(onNodeSelected).toHaveBeenLastCalledWith({ id: 'waiter-isco', styleType: 'waiter' });

            cy.emit('tap', cy, { position: { x: 1, y: 1 } });
            expect(onNodeSelected).toHaveBeenLastCalledWith({});

            cy.emit('cxttap', cy.node('waiter-isco'));
            cy.emit('cxttap', cy.getElementById('edge_customer-duda_waiter-isco'));
            expect(cy.elements().length).toBe(3);
            expect(onLayoutChanged).not.toHaveBeenCalled();
        });

        it('switching readOnly toggles grabbing and editing', () => {
            const { cy, rerender, onLayoutChanged } = renderCanvas({ layout: LAYOUT.slice(0, 1), readOnly: true });
            rerender({ readOnly: false });
            expect(cy.node('customer-duda').grabbable).toBe(true);
            cy.emit('tap', cy, { position: { x: 1, y: 1 } });
            expect(onLayoutChanged).toHaveBeenCalledTimes(1);

            rerender({ readOnly: true });
            expect(cy.node('customer-duda').grabbable).toBe(false);
        });
    });

    it('selects the node given by nodeIdSelected and unselects the rest', () => {
        const { cy, rerender } = renderCanvas({ layout: LAYOUT });
        rerender({ nodeIdSelected: 'customer-duda' });
        expect(cy.node('customer-duda').selected).toBe(true);

        rerender({ nodeIdSelected: 'waiter-isco' });
        expect(cy.node('customer-duda').selected).toBe(false);
        expect(cy.node('waiter-isco').selected).toBe(true);
    });
});
