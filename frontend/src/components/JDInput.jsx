const JDInput = ({ jd, setJd, disabled = false }) => {
  return (
    <div>
      <textarea
        rows="8"
        value={jd}
        onChange={(e) => setJd(e.target.value)}
        placeholder={disabled ? "Connecting to server..." : "Paste job description here..."}
        maxLength={10000}
        disabled={disabled}
      />
    </div>
  );
};

export default JDInput;
