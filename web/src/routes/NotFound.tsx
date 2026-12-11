import { Link } from "react-router";

export function NotFound() {
  return (
    <div className="empty" style={{ marginTop: 40 }}>
      <h2>Nothing here</h2>
      <p>
        That page does not exist. <Link to="/">Back to the library</Link>
      </p>
    </div>
  );
}
