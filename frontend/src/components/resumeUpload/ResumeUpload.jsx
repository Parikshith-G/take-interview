import { useState } from "react";
import "./ResumeUpload.css"; // Import the new separate CSS file
const ResumeUpload = ({ setResume, notify, disabled = false }) => {
  // Added notify prop
  const [fileName, setFileName] = useState("No file selected");
  const [isDragging, setIsDragging] = useState(false);
  const [hasFile, setHasFile] = useState(false);

  const handleFile = (file) => {
    if (disabled || !file) return;

    // 5MB Limit to protect your EC2 memory
    const MAX_SIZE = 5 * 1024 * 1024;

    if (file.size > MAX_SIZE) {
      notify("File too large! Please upload a resume under 5MB.");
      return;
    }

    setResume(file);
    setFileName(file.name);
    setHasFile(true);
  };
  const handleChange = (e) => {
    if (disabled) return;
    handleFile(e.target.files[0]);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    if (disabled) return;
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    handleFile(e.dataTransfer.files[0]);
  };

  return (
    <div className="upload-wrapper-full">
      <label
        className={`upload-box ${isDragging ? "dragging" : ""} ${hasFile ? "has-file" : ""} ${disabled ? "disabled" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          type="file"
          accept=".pdf,.doc,.docx"
          onChange={handleChange}
          disabled={disabled}
          hidden /* Hides the default ugly input */
        />

        <div className="upload-content">
          {/* Cloud Upload Icon */}
          <svg
            className="upload-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>

          <span className="upload-text">
            {hasFile ? fileName : "Click or Drag Resume Here"}
          </span>

          <span className="upload-hint">
            {hasFile ? "Click to change file" : "Supported: PDF, DOCX"}
          </span>
        </div>
      </label>
    </div>
  );
};

export default ResumeUpload;
