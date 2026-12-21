import "../App.css";

const LoadingSpinner = () => {
  return (
    <div className="spinner-container">
      <div className="spinner" />
      <p>Analyzing resume...</p>
    </div>
  );
};

export default LoadingSpinner;
