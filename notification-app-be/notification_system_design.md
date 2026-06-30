# Stage 1

### REST API Design
The microservice handles publishing, retrieving, and marking campus notifications as read. All endpoints use JSON payloads and require standard authorization.

#### 1. Publish Notification
* **Endpoint:** `POST /api/v1/notifications`
* **Headers:** 
  * `Content-Type: application/json`
  * `Authorization: Bearer <token>`
* **Request Body:**
```json
{
  "type": "Placement",
  "message": "Apple Inc. is hiring Software Engineering Interns.",
  "studentIds": [1042, 1043]
}
```
* **Response (201 Created):**
```json
{
  "status": "success",
  "message": "Notifications queued for delivery"
}
```

#### 2. Get Notifications
* **Endpoint:** `GET /api/v1/students/notifications`
* **Headers:**
  * `Authorization: Bearer <token>`
* **Query Parameters:**
  * `limit` (optional, default: 10)
  * `cursor` (optional, for pagination)
* **Response (200 OK):**
```json
{
  "status": "success",
  "notifications": [
    {
      "id": "faac7519-2141-438c-ace3-d5874e7a2572",
      "type": "Placement",
      "message": "Apple Inc. is hiring Software Engineering Interns.",
      "isRead": false,
      "timestamp": "2026-06-30T06:39:53Z"
    }
  ],
  "nextCursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTA2LTMwVDA2OjM5OjUzWiIsImlkIjoiZmFhYzc1MTktMjE0MS00MzhjLWFjZTMtZDU4NzRlN2EyNTcyIn0="
}
```

#### 3. Mark Notification as Read
* **Endpoint:** `PATCH /api/v1/notifications/:id/read`
* **Headers:**
  * `Authorization: Bearer <token>`
* **Response (200 OK):**
```json
{
  "status": "success",
  "message": "Notification marked as read"
}
```

---

### JSON Schemas

#### Publish Notification Schema
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "PublishNotification",
  "type": "object",
  "properties": {
    "type": {
      "type": "string",
      "enum": ["Placement", "Result", "Event"]
    },
    "message": {
      "type": "string",
      "maxLength": 500
    },
    "studentIds": {
      "type": "array",
      "items": {
        "type": "integer"
      },
      "minItems": 1
    }
  },
  "required": ["type", "message", "studentIds"],
  "additionalProperties": false
}
```

#### Get Notifications Response Schema
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "GetNotificationsResponse",
  "type": "object",
  "properties": {
    "status": {
      "type": "string"
    },
    "notifications": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": { "type": "string", "format": "uuid" },
          "type": { "type": "string", "enum": ["Placement", "Result", "Event"] },
          "message": { "type": "string" },
          "isRead": { "type": "boolean" },
          "timestamp": { "type": "string", "format": "date-time" }
        },
        "required": ["id", "type", "message", "isRead", "timestamp"]
      }
    },
    "nextCursor": {
      "type": ["string", "null"]
    }
  },
  "required": ["status", "notifications"]
}
```

---

### Real-Time Delivery Mechanism
For real-time delivery, **Server-Sent Events (SSE)** is the ideal choice. 

* **Why SSE over WebSockets:** WebSockets are bidirectional and overlayed with complex protocol negotiation. Campus notifications are strictly unidirectional (server pushing updates to students). SSE operates over standard HTTP/2, supports automatic reconnection out of the box, handles firewalls effortlessly, and has a significantly smaller connection memory footprint on the server.
* **Mechanism:** When a student logs in, the client establishes an HTTP connection to `/api/v1/notifications/stream`. The server holds this connection open and pushes new notification events as they are published.

---

# Stage 2

### Database Selection
A relational database like **PostgreSQL** is the optimal choice:
1. **Data Integrity & Consistency:** Notifications represent critical academic activities (e.g., placements, exam results). Relational databases offer full ACID compliance, ensuring notifications are never lost or corrupted.
2. **Relationships:** The system involves relational integrity between students, courses, and notifications. Foreign key constraints ensure data consistency.
3. **Structured Queries & Indexes:** The access patterns (filtering by student, reading state, sorting by time) map naturally to indexable SQL tables.

---

### DB Schema (PostgreSQL)

```sql
CREATE TYPE notification_type AS ENUM ('Placement', 'Result', 'Event');

CREATE TABLE students (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    type notification_type NOT NULL,
    message VARCHAR(500) NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

---

### Queries

#### Insert Notification
```sql
INSERT INTO notifications (student_id, type, message) 
VALUES ($1, $2, $3);
```

#### Fetch Unread Notifications (Most Recent First)
```sql
SELECT id, type, message, is_read, created_at 
FROM notifications 
WHERE student_id = $1 AND is_read = FALSE 
ORDER BY created_at DESC;
```

#### Mark Notification as Read
```sql
UPDATE notifications 
SET is_read = TRUE 
WHERE id = $1 AND student_id = $2;
```

---

# Stage 3

### Query Analysis
The query is slow:
```sql
SELECT * FROM notifications 
WHERE studentID = 1042 AND isRead = false 
ORDER BY createdAt DESC;
```

#### Why it is slow:
Without appropriate indexes, the database has to execute a Full Table Scan or scan an inefficient single-column index on `studentID`. If student `1042` has thousands of notifications, the database will fetch all matching rows and perform a dynamic sort in memory (`filesort`), which is computationally expensive ($O(M \log M)$ sorting cost where $M$ is the matching rows).

#### Proposed Optimization:
Create a composite index spanning all three fields in the query:
```sql
CREATE INDEX idx_notifications_student_unread_created 
ON notifications (student_id, is_read, created_at DESC);
```

#### Computational Cost:
* **Query Time:** Drops from $O(N)$ (table scan) to $O(\log N)$ (index lookup) to locate the exact unread rows. Since the index is pre-sorted on `created_at DESC`, the sorting cost becomes $O(1)$.
* **Write Overhead:** Very minor. Inserts and updates will require updating the B-Tree index, which runs in $O(\log N)$ time.
* **Storage Cost:** Marginal increase in disk space to maintain the index tree structures.

#### Critique of "Index every column to be safe":
Indexing every column is highly counterproductive:
1. **Wasted Disk & Memory:** Indexes must be held in memory (Buffer Pool) for performance. Indexing everything bloats memory consumption, squeezing out cached data pages.
2. **Degraded Write Performance:** Every `INSERT`, `UPDATE`, or `DELETE` requires updating every single index on that table, creating huge I/O bottlenecks.
3. **Query Optimizer Confusion:** The database query optimizer might choose suboptimal index merge strategies instead of using a clean composite index.

#### Query: Students receiving a Placement notification in the last 7 days
```sql
SELECT DISTINCT s.id, s.name, s.email 
FROM students s
JOIN notifications n ON s.id = n.student_id
WHERE n.type = 'Placement' 
  AND n.created_at >= NOW() - INTERVAL '7 days';
```

---

# Stage 4

### Read Amplification & DB Overload
Querying the DB on every single page load for 50,000+ users creates massive read amplification and DB connection exhaustion.

#### Strategies & Trade-offs:

| Strategy | Trade-offs |
|---|---|
| **Redis Cache-Aside** (Cache top 20 notifications per student) | **Pros:** Extremely fast reads (~1ms), offloads DB.<br>**Cons:** Requires cache invalidation on write; higher memory cost. |
| **Write-Through Caching** (Write to DB and cache concurrently) | **Pros:** Cache is always consistent, read paths are instant.<br>**Cons:** Slightly higher write latency due to dual-write path. |
| **Read Replicas** (Direct all read traffic to read-only DB replicas) | **Pros:** Scales read throughput linearly, zero application-level caching complexity.<br>**Cons:** Master-replica replication lag can show stale notifications temporarily. |
| **SSE / WebSockets Push Only** (Maintain in-memory state on connection) | **Pros:** Avoids page-load pulling entirely.<br>**Cons:** Complex to manage connection state, load balancers, and memory usage per socket. |

#### Recommended Hybrid Approach:
Use **Redis Cache-Aside** for page load queries (caching the serialized notification list) combined with **Server-Sent Events (SSE)** to push incremental real-time notifications to active sessions without database lookups.

---

# Stage 5

### Shortcomings of Synchronous Implementation
The synchronous `notify_all` loop has severe performance and reliability flaws:
1. **Network Latency Bottleneck:** If sending an email takes 100ms, processing 50,000 students sequentially will take **83 minutes**. Single-threaded Node.js event loop blockages or timeouts will occur.
2. **Lack of Fault Tolerance:** A failure at student 200 (e.g., SMTP socket error) crashes the loop. The remaining 49,800 students never receive their notifications, and there is no way to resume from the failure point.
3. **Resource Starvation:** Opening and closing thousands of database connections and API sockets simultaneously will exhaust system resources and trigger rate limits on downstream mail services.

---

### Should saving to DB and sending email happen together?
**No.** 
* Database inserts are fast, local, ACID-compliant transactions.
* Email dispatching is a slow, unreliable third-party HTTP/SMTP connection.
* Coupling them in a single transaction holds database connections open for excessively long periods and risks rolling back database records if the email network fails (even though we still want the student to see the notification in their inbox).

---

### Redesign: Queue-Based Architecture
We decouple the request, saving the event record to the DB, and processing notifications using a worker queue (e.g., BullMQ / RabbitMQ) with batch database inserts.

```javascript
// Publisher (HTTP Request Handler)
async function notifyAll(studentIds, message) {
    const notificationGroupId = uuidv4();
    
    // Batch insert notification records into the database
    await db.batchInsertNotifications(studentIds, message, notificationGroupId);
    
    // Enqueue a job to process the email distribution asynchronously
    await notificationQueue.add('sendBulkEmails', {
        studentIds,
        message,
        notificationGroupId
    }, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 }
    });
}

// Worker (Background Process)
notificationQueue.process('sendBulkEmails', async (job) => {
    const { studentIds, message } = job.data;
    const batchSize = 100;
    
    for (let i = 0; i < studentIds.length; i += batchSize) {
        const batch = studentIds.slice(i, i + batchSize);
        await Promise.all(batch.map(studentId => 
            emailService.send(studentId, message)
                .catch(err => logError(studentId, err))
        ));
    }
});
```

---

# Stage 6

### Priority Inbox Approach
Priority is calculated dynamically using a multi-level sort:
1. **Weight:** Category weights (`Placement` = 3, `Result` = 2, `Event` = 1, unknown = 0).
2. **Recency:** Timestamp descending.

Strict category weight comes first, ensuring placements are always above results, and results are always above events, with recency determining the order within each category.

---

### Efficient Retrieval at Scale
To maintain the top 10 notifications efficiently when new notifications continuously stream in:
1. **In-Memory Stream Processing (Min-Heap):** 
   If notifications are fetched as a stream, we can maintain a Min-Heap of size 10. For every incoming item, we compare it with the root (minimum priority in our heap). If the new item has a higher priority, we extract the min and insert the new item. Time complexity is $O(M \log N)$ where $M$ is the incoming stream size and $N=10$.
2. **Redis Sorted Sets (ZSET):**
   For production scaling, store each student's unread notifications in a Redis Sorted Set. The score is calculated as:
   $$\text{Score} = (\text{Weight} \times 10^{10}) + \text{Timestamp\_Epoch}$$
   This ensures that sorting is pre-computed on write. To display the top 10:
   `ZREVRANGE student:1042:notifications 0 9`
   This is an $O(\log K + N)$ operation, which scales efficiently.

---

### Priority Inbox Implementation
The functioning script to pull and prioritize notifications is implemented in [priority_inbox.js](file:///Users/abhijeetrai/Documents/test/priority_inbox.js).


