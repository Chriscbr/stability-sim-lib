/**
 * Min-heap priority queue with deterministic tie-breaking.
 *
 * Items are ordered by (priority, insertionOrder) so that equal-priority
 * items are extracted in FIFO order.  This guarantees deterministic
 * event ordering in the simulation engine.
 *
 * Validates: Requirements 1.1, 1.2
 */
export class PriorityQueue {
    heap = [];
    counter = 0;
    get size() {
        return this.heap.length;
    }
    /** Insert an item with the given priority (lower = higher urgency). */
    insert(item, priority) {
        if (Number.isNaN(priority)) {
            throw new Error(`PriorityQueue: NaN priority`);
        }
        const entry = { item, priority, order: this.counter++ };
        this.heap.push(entry);
        this.bubbleUp(this.heap.length - 1);
    }
    /** Remove and return the minimum-priority item, or undefined if empty. */
    extractMin() {
        if (this.heap.length === 0)
            return undefined;
        const min = this.heap[0];
        const last = this.heap.pop();
        if (this.heap.length > 0) {
            this.heap[0] = last;
            this.sinkDown(0);
        }
        return min.item;
    }
    /** Return the minimum-priority item without removing it, or undefined if empty. */
    peek() {
        return this.heap.length === 0 ? undefined : this.heap[0].item;
    }
    /** Remove all items and reset the insertion counter. */
    clear() {
        this.heap = [];
        this.counter = 0;
    }
    // --- heap internals ---
    less(i, j) {
        const a = this.heap[i];
        const b = this.heap[j];
        if (a.priority !== b.priority)
            return a.priority < b.priority;
        return a.order < b.order;
    }
    swap(i, j) {
        const tmp = this.heap[i];
        this.heap[i] = this.heap[j];
        this.heap[j] = tmp;
    }
    bubbleUp(i) {
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (this.less(i, parent)) {
                this.swap(i, parent);
                i = parent;
            }
            else {
                break;
            }
        }
    }
    sinkDown(i) {
        const n = this.heap.length;
        while (true) {
            let smallest = i;
            const left = 2 * i + 1;
            const right = 2 * i + 2;
            if (left < n && this.less(left, smallest))
                smallest = left;
            if (right < n && this.less(right, smallest))
                smallest = right;
            if (smallest === i)
                break;
            this.swap(i, smallest);
            i = smallest;
        }
    }
}
//# sourceMappingURL=priority-queue.js.map